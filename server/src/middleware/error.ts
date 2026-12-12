import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { AppError } from '../lib/errors.js';

const UNIQUE_LABELS: Record<string, string> = { niat_id: 'NIAT ID', niatId: 'NIAT ID', email: 'email address', code: 'ID', name: 'name' };

function normalise(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    const first = details[0];
    return new AppError(400, 'VALIDATION', first ? `${first.path ? first.path + ': ' : ''}${first.message}` : 'Invalid input', details);
  }
  if (err instanceof multer.MulterError) return new AppError(400, 'UPLOAD', err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large' : err.message);
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      const raw = JSON.stringify(err.meta ?? {});
      const key = Object.keys(UNIQUE_LABELS).find((k) => raw.includes(`"${k}"`) || raw.includes(`_${k}_key`));
      return new AppError(409, 'DUPLICATE', `That ${key ? UNIQUE_LABELS[key] : 'value'} is already in use`);
    }
    if (err.code === 'P2003') return new AppError(409, 'IN_USE', 'This record is linked to other records, so it cannot be changed or removed');
    if (err.code === 'P2025') return new AppError(404, 'NOT_FOUND', 'Record not found');
    if (err.code === 'P2034') return new AppError(409, 'RETRY', 'Someone else changed this at the same moment. Please try again.');
  }
  if (err instanceof Error && /23514|violates check constraint|can only change through/.test(err.message))
    return new AppError(409, 'STOCK_RULE', 'That change would break a stock rule, so nothing was saved');
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) return new AppError(status, 'BAD_REQUEST', 'The request could not be read');
  return new AppError(500, 'INTERNAL', 'Something went wrong on the server. Nothing was saved.');
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const e = normalise(err);
  if (e.status >= 500) console.error(`${req.method} ${req.path}`, err);
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details } });
}
