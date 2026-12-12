import { execSync } from 'node:child_process';
import pg from 'pg';

/** Rebuilds the test database from the real migrations, triggers included. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:54329/lab5_test';
  if (!new URL(url).pathname.endsWith('_test')) throw new Error('The test database name must end in _test');
  const client = new pg.Client(url);
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.end();
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, stdio: 'pipe' });
}
