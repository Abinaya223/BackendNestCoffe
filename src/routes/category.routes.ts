import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { verifyToken, authorizeAdmin } from '../middleware/auth';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();
const categorySchema = z.object({
  name: z.string().trim().min(2, 'Nama kategori minimal 2 karakter').max(80),
});

router.get('/', asyncHandler(async (_req, res) => {
  const [rows] = await pool.query('SELECT * FROM categories ORDER BY name');
  res.json({ data: rows });
}));

router.post('/', verifyToken, authorizeAdmin, asyncHandler(async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Nama kategori tidak valid.', errors: parsed.error.flatten() });
  }
  try {
    const [result] = await pool.execute<any>('INSERT INTO categories (name) VALUES (?)', [parsed.data.name]);
    return res.status(201).json({ message: 'Kategori berhasil dibuat.', id: result.insertId });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Nama kategori sudah digunakan.' });
    throw error;
  }
}));

router.put('/:id', verifyToken, authorizeAdmin, asyncHandler(async (req, res) => {
  const parsed = categorySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: 'Nama kategori tidak valid.', errors: parsed.error.flatten() });
  }
  try {
    const [existing] = await pool.execute<any[]>('SELECT id FROM categories WHERE id = ?', [req.params.id]);
    if (!existing.length) return res.status(404).json({ message: 'Kategori tidak ditemukan.' });
    await pool.execute('UPDATE categories SET name = ? WHERE id = ?', [parsed.data.name, req.params.id]);
    return res.json({ message: 'Kategori berhasil diperbarui.' });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Nama kategori sudah digunakan.' });
    throw error;
  }
}));

router.delete('/:id', verifyToken, authorizeAdmin, asyncHandler(async (req, res) => {
  try {
    const [result] = await pool.execute<any>('DELETE FROM categories WHERE id = ?', [req.params.id]);
    if (!result.affectedRows) return res.status(404).json({ message: 'Kategori tidak ditemukan.' });
    return res.json({ message: 'Kategori berhasil dihapus.' });
  } catch (error: any) {
    if (error?.code === 'ER_ROW_IS_REFERENCED_2' || error?.code === 'ER_ROW_IS_REFERENCED') {
      return res.status(409).json({ message: 'Kategori masih digunakan oleh produk dan tidak dapat dihapus.' });
    }
    throw error;
  }
}));

export default router;
