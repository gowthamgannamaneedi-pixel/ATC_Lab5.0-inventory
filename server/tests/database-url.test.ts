import { expect, it } from 'vitest';
import { databaseUrl } from '../src/lib/database-url.js';

it('adds TLS settings to Supabase addresses only', () => {
  const pooler = 'postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
  expect(databaseUrl(` ${pooler}\n`, 'app')).toBe(`${pooler}?uselibpqcompat=true&sslmode=require`);
  expect(databaseUrl(pooler, 'migrations')).toBe(`${pooler}?sslmode=require`);
  expect(databaseUrl(`${pooler}?pgbouncer=true`, 'migrations')).toBe(`${pooler}?pgbouncer=true&sslmode=require`);
  for (const same of [`${pooler}?sslmode=verify-full`, 'postgresql://postgres@localhost:54329/lab5']) expect(databaseUrl(same, 'app')).toBe(same);
});
