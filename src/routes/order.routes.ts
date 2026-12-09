
import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { AuthRequest, verifyToken, authorizeAdmin } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

const EXCHANGE_RATE = 16000;

const orderSchema = z.object({
  items: z.array(z.object({
    product_id: z.number().int().positive(),
    quantity: z.number().int().positive(),
  })).min(1),
  payment_method: z.enum(['cash', 'transfer', 'qris']).default('cash'),
});

router.post('/', verifyToken, asyncHandler(async (req: AuthRequest, res) => {
  const parsed = orderSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: 'Item pesanan tidak valid.',
      errors: parsed.error.flatten(),
    });
  }

  // Gabungkan produk yang memiliki ID sama.
  const quantities = new Map<number, number>();

  for (const item of parsed.data.items) {
    quantities.set(
      item.product_id,
      (quantities.get(item.product_id) || 0) + item.quantity,
    );
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    let totalUSD = 0;

    const prepared: Array<{
      id: number;
      quantity: number;
      price: number;
      subtotal: number;
    }> = [];

    for (const [productId, quantity] of quantities.entries()) {
      const [rows] = await connection.execute<any[]>(
        'SELECT id, price, stock FROM products WHERE id = ? AND is_active = 1 FOR UPDATE',
        [productId],
      );

      if (!rows.length || Number(rows[0].stock) < quantity) {
        throw new Error(
          `Produk ID ${productId} tidak tersedia atau stok tidak mencukupi.`,
        );
      }

      // Harga asli dari database masih Rupiah.
      const priceIDR = Number(rows[0].price);

      // Konversi harga Rupiah menjadi Dolar.
      const priceUSD = Number(
        (priceIDR / EXCHANGE_RATE).toFixed(2),
      );

      const subtotalUSD = Number(
        (priceUSD * quantity).toFixed(2),
      );

      prepared.push({
        id: productId,
        quantity,
        price: priceUSD,
        subtotal: subtotalUSD,
      });

      totalUSD += subtotalUSD;
    }

    totalUSD = Number(totalUSD.toFixed(2));

    // Simpan total transaksi dalam USD.
    const [orderResult] = await connection.execute<any>(
      'INSERT INTO orders (user_id, total_amount, status) VALUES (?, ?, ?)',
      [req.user!.id, totalUSD, 'pending'],
    );

    for (const item of prepared) {
      // Simpan detail transaksi dalam USD.
      await connection.execute(
        `INSERT INTO order_items
         (order_id, product_id, quantity, unit_price, subtotal)
         VALUES (?, ?, ?, ?, ?)`,
        [
          orderResult.insertId,
          item.id,
          item.quantity,
          item.price,
          item.subtotal,
        ],
      );

      // Stok tetap berkurang sesuai jumlah pembelian.
      await connection.execute(
        'UPDATE products SET stock = stock - ? WHERE id = ?',
        [item.quantity, item.id],
      );
    }

    // Simpan pembayaran dalam USD.
    await connection.execute(
      `INSERT INTO payments (order_id, method, status, amount)
       VALUES (?, ?, ?, ?)`,
      [
        orderResult.insertId,
        parsed.data.payment_method,
        'unpaid',
        totalUSD,
      ],
    );

    await connection.commit();

    res.status(201).json({
      message: 'Pesanan berhasil dibuat.',
      order_id: orderResult.insertId,
      total_amount: totalUSD,
      currency: 'USD',
      exchange_rate: EXCHANGE_RATE,
      status: 'pending',
    });

  } catch (error: any) {
    await connection.rollback();

    res.status(400).json({
      message: error?.message || 'Pesanan gagal dibuat.',
    });
  } finally {
    connection.release();
  }
}));

router.get('/mine', verifyToken, asyncHandler(async (req: AuthRequest, res) => {
  const [rows] = await pool.execute(
    `SELECT o.*, p.method AS payment_method, p.status AS payment_status
     FROM orders o
     LEFT JOIN payments p ON p.order_id = o.id
     WHERE o.user_id = ?
     ORDER BY o.created_at DESC`,
    [req.user!.id],
  );

  res.json({ data: rows });
}));

router.get('/', verifyToken, authorizeAdmin, asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT o.*, u.name AS customer_name, u.email AS customer_email,
            p.method AS payment_method, p.status AS payment_status
     FROM orders o
     JOIN users u ON u.id = o.user_id
     LEFT JOIN payments p ON p.order_id = o.id
     ORDER BY o.created_at DESC`,
  );

  res.json({ data: rows });
}));

router.patch('/:id/status', verifyToken, authorizeAdmin, asyncHandler(async (req: AuthRequest, res) => {
  const parsed = z.object({
    status: z.enum(['pending', 'processing', 'completed', 'cancelled']),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      message: 'Status pesanan tidak valid.',
    });
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [orders] = await connection.execute<any[]>(
      'SELECT id, status FROM orders WHERE id = ? FOR UPDATE',
      [req.params.id],
    );

    if (!orders.length) {
      await connection.rollback();

      return res.status(404).json({
        message: 'Pesanan tidak ditemukan.',
      });
    }

    const previousStatus = String(orders[0].status);
    const nextStatus = parsed.data.status;

    if (previousStatus === 'cancelled' && nextStatus !== 'cancelled') {
      await connection.rollback();

      return res.status(409).json({
        message: 'Pesanan yang sudah dibatalkan tidak dapat diaktifkan kembali.',
      });
    }

    if (previousStatus !== 'cancelled' && nextStatus === 'cancelled') {
      const [items] = await connection.execute<any[]>(
        'SELECT product_id, quantity FROM order_items WHERE order_id = ?',
        [req.params.id],
      );

      for (const item of items) {
        await connection.execute(
          'UPDATE products SET stock = stock + ? WHERE id = ?',
          [item.quantity, item.product_id],
        );
      }
    }

    await connection.execute(
      'UPDATE orders SET status = ? WHERE id = ?',
      [nextStatus, req.params.id],
    );

    await connection.commit();

    res.json({
      message: 'Status pesanan berhasil diperbarui.',
    });

  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}));

export default router;
