import { z } from 'zod';
import { env } from '../env.js';

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().trim().max(100).default(''),
});
export const idParam = z.object({ id: z.uuid() });
export const dateString = z.iso.date();
/** Treats '' and null as "not provided" for optional form fields. */
export const optionalText = (max = 2000) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const optionalId = z.union([z.uuid(), z.literal(''), z.null()]).optional().transform((v) => v || null);
export const optionalDate = z.union([dateString, z.literal(''), z.null()]).optional().transform((v) => (v ? new Date(v) : null));

const pad = (n: number) => String(n).padStart(6, '0');
export const txnCode = (seq: number) => `TXN-${pad(seq)}`;
export const issueCode = (seq: number) => `ISS-${pad(seq)}`;

/** Today's date (YYYY-MM-DD) where the lab is, not where the server is. */
export const labToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: env.LAB_TIMEZONE }).format(new Date());
export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
