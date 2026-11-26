import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { verifyToken, authorizeAdmin } from '../middleware/auth';
import { upload } from '../middleware/upload';
import cloudinary from '../config/cloudinary';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

const productSchema = z.object({
  category_id: z.coerce.number().int().positive(),
  name: z.string().trim().min(2).max(120),
  description: z.string().optional(),
  price: z.coerce.number().positive(),
  stock: z.coerce.number().int().min(0),
});

async function uploadProductImage(buffer: Buffer): Promise<string> {
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    throw new Error('Konfigurasi Cloudinary belum lengkap.');
  }
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'nestcoffe/products', resource_type: 'image' },
      (error, result) => {
        if (error) return reject(error);
        if (!result?.secure_url) return reject(new Error('Cloudinary tidak mengembalikan URL gambar.'));
        resolve(result.secure_url);
      },
    );
    stream.end(buffer);
  });
}

router.get('/', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, c.name AS category_name
     FROM products p
     JOIN categories c ON c.id = p.category_id
     WHERE p.is_active = 1
     ORDER BY p.created_at DESC`,
  );
  res.json({ data: rows });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<any[]>(
    `SELECT p.*, c.name AS category_name
     FROM products p
     JOIN categories c ON c.id = p.category_id
     WHERE p.id = ? AND p.is_active = 1`,
    [req.params.id],
  );
  if (!rows.length) return res.status(404).json({ message: 'Produk tidak ditemukan.' });
  res.json({ data: rows[0] });
}));

router.post('/', verifyToken, authorizeAdmin, upload.single('image'), asyncHandler(async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Data produk tidak valid.', errors: parsed.error.flatten() });
  }
  const imageUrl = req.file ? await uploadProductImage(req.file.buffer) : null;
  const [result] = await pool.execute<any>(
    `INSERT INTO products (category_id, name, description, price, stock, image_url)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [parsed.data.category_id, parsed.data.name, parsed.data.description || null,
      parsed.data.price, parsed.data.stock, imageUrl],
  );
  res.status(201).json({ message: 'Produk berhasil dibuat.', id: result.insertId, image_url: imageUrl });
}));

router.put('/:id', verifyToken, authorizeAdmin, upload.single('image'), asyncHandler(async (req, res) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Data produk tidak valid.', errors: parsed.error.flatten() });
  }
  let imageUrl: string | null | undefined;
  if (req.file) imageUrl = await uploadProductImage(req.file.buffer);
  const [existing] = await pool.execute<any[]>(
    'SELECT id FROM products WHERE id = ? AND is_active = 1',
    [req.params.id],
  );
  if (!existing.length) return res.status(404).json({ message: 'Produk tidak ditemukan.' });

  const sql = imageUrl === undefined
    ? `UPDATE products SET category_id = ?, name = ?, description = ?, price = ?, stock = ? WHERE id = ? AND is_active = 1`
    : `UPDATE products SET category_id = ?, name = ?, description = ?, price = ?, stock = ?, image_url = ? WHERE id = ? AND is_active = 1`;
  const params = imageUrl === undefined
    ? [parsed.data.category_id, parsed.data.name, parsed.data.description || null,
        parsed.data.price, parsed.data.stock, req.params.id]
    : [parsed.data.category_id, parsed.data.name, parsed.data.description || null,
        parsed.data.price, parsed.data.stock, imageUrl, req.params.id];
  await pool.execute(sql, params);
  res.json({ message: 'Produk berhasil diperbarui.' });
}));

router.delete('/:id', verifyToken, authorizeAdmin, asyncHandler(async (req, res) => {
  const [result] = await pool.execute<any>(
    'UPDATE products SET is_active = 0 WHERE id = ? AND is_active = 1',
    [req.params.id],
  );
  if (!result.affectedRows) return res.status(404).json({ message: 'Produk tidak ditemukan.' });
  res.json({ message: 'Produk berhasil dinonaktifkan.' });
}));

export default router;
