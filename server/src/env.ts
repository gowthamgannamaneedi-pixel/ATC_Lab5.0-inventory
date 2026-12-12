import 'dotenv/config';
import { z } from 'zod';
import { databaseUrl } from './lib/database-url.js';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1)
    .refine((u) => /^postgres(ql)?:\/\//.test(u.trim()), 'This must be the database address that starts with postgresql://, not the project URL')
    .refine((u) => !u.includes('[YOUR-PASSWORD]'), 'Replace [YOUR-PASSWORD] with the database password')
    .transform((u) => databaseUrl(u, 'app')),
  SUPABASE_URL: z.url().transform((u) => u.replace(/\/$/, '')),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  /** Only for projects still on the legacy shared HS256 secret. Leave empty to verify through JWKS. */
  SUPABASE_JWT_SECRET: z.string().optional().transform((v) => v || undefined),
  /** Public address of the web app. It is printed inside every QR code. */
  APP_URL: z.url().transform((u) => u.replace(/\/$/, '')),
  CORS_ORIGINS: z.string().transform((s) => s.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)),
  LAB_TIMEZONE: z.string().default('Asia/Kolkata'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}
export const env = parsed.data;
