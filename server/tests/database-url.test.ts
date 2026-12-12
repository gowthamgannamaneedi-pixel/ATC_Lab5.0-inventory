import { expect, it } from 'vitest';
import { databaseUrl } from '../src/lib/database-url.js';

it('adds TLS settings to Supabase addresses only', () => {
  const pooler = 'postgresql://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres';
  expect(databaseUrl(` ${pooler}\n`, 'app')).toBe(`${pooler}?uselibpqcompat=true&sslmode=require`);
  expect(databaseUrl(pooler, 'migrations')).toBe(`${pooler}?sslmode=require`);
  expect(databaseUrl(`${pooler}?pgbouncer=true`, 'migrations')).toBe(`${pooler}?pgbouncer=true&sslmode=require`);
  const odd = 'a@b#c/d?e&f:g';
  const parsed = new URL(databaseUrl(pooler.replace(':pw@', `:${odd}@`), 'app'));
  expect([decodeURIComponent(parsed.password), parsed.hostname, parsed.searchParams.get('sslmode')]).toEqual([odd, 'aws-0-ap-south-1.pooler.supabase.com', 'require']);
  expect(databaseUrl(pooler.replace(':pw@', ':a%40b@'), 'migrations')).toContain(':a%40b@aws');
  for (const same of [`${pooler}?sslmode=verify-full`, 'postgresql://postgres@localhost:54329/lab5']) expect(databaseUrl(same, 'app')).toBe(same);
});
