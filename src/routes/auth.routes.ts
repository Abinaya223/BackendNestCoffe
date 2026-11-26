import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../config/db';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();
const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8)
});
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

router.post('/register', asyncHandler(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Validasi gagal', errors: parsed.error.flatten() });
  const { name, password } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();
  const [existing] = await pool.execute<any[]>('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length) return res.status(409).json({ message: 'Email sudah digunakan' });
  const hash = await bcrypt.hash(password, 12);
  try {
    const [result] = await pool.execute<any>('INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)', [name,email,hash,'customer']);
    return res.status(201).json({ message: 'Registrasi berhasil', data: { id: result.insertId, name, email, role: 'customer' } });
  } catch (error: any) {
    if (error?.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'Email sudah digunakan.' });
    throw error;
  }
}));

router.post('/login', asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Email/password tidak valid' });
  const [rows] = await pool.execute<any[]>('SELECT id,name,email,password,role FROM users WHERE email = ?', [parsed.data.email.trim().toLowerCase()]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(parsed.data.password, user.password))) {
    return res.status(401).json({ message: 'Email atau password salah' });
  }
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET!, { expiresIn: '1d' });
  return res.json({ message: 'Login berhasil', token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));
export default router;
