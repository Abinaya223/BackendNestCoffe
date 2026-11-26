import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.routes';
import categoryRoutes from './routes/category.routes';
import productRoutes from './routes/product.routes';
import orderRoutes from './routes/order.routes';
import { pool } from './config/db';
import { asyncHandler } from './utils/asyncHandler';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24) {
  throw new Error('JWT_SECRET wajib diisi dan minimal 24 karakter pada file .env.');
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', asyncHandler(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ message: 'nestCoffe API aktif', database: 'connected' });
}));

app.get('/', (_req: Request, res: Response) => {
    res.json({
        message: 'Welcome to nestCoffe API',
        status: 'Running',
        endpoints: [
            '/api/health',
            '/api/auth',
            '/api/categories',
            '/api/products',
            '/api/orders'
        ]
    });
});

app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);

app.use((_req, res) => res.status(404).json({ message: 'Endpoint tidak ditemukan.' }));

app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  if (error?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ message: 'Ukuran gambar maksimal 5 MB.' });
  }
  if (error?.message === 'File harus berupa gambar.') {
    return res.status(400).json({ message: error.message });
  }
  return res.status(500).json({ message: error?.message || 'Terjadi kesalahan server.' });
});

const PORT = 3000;

app.listen(PORT, () => {
    console.log(
        `nestCoffe API berjalan di http://localhost:${PORT}`
    );

    console.log("Koneksi MySQL berhasil.");
});
