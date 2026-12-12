import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { prisma } from './db.js';
import { env } from './env.js';
import { notFound } from './lib/errors.js';
import { idParam } from './lib/util.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler } from './middleware/error.js';
import { account } from './routes/account.js';
import { catalogue } from './routes/catalogue.js';
import { insights } from './routes/insights.js';
import { packets } from './routes/packets.js';
import { projects } from './routes/projects.js';
import { stock } from './routes/stock.js';
import { students } from './routes/students.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // Render terminates TLS in front of the app.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.CORS_ORIGINS, exposedHeaders: ['Content-Disposition'], maxAge: 86400 }));
  app.use(express.json({ limit: '200kb' }));

  app.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });

  const api = express.Router();
  if (env.NODE_ENV !== 'test') api.use(rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMIT', message: 'Too many requests. Wait a minute and try again.' } } }));

  // <img> tags cannot send a token, so images are reachable by their random id only.
  api.get('/files/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const f = await prisma.storedFile.findUnique({ where: { id } });
    if (!f) throw notFound('Image');
    res.set({ 'Content-Type': f.contentType, 'Cache-Control': 'public, max-age=31536000, immutable' }).send(Buffer.from(f.data));
  });

  api.use(authenticate);
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use('/packets', packets);
  api.use('/students', students);
  api.use('/projects', projects);
  api.use(account, catalogue, stock, insights);
  api.use(() => {
    throw notFound('Page');
  });

  app.use('/api', api);
  app.use(errorHandler);
  return app;
}
