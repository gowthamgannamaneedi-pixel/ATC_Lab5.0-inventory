// Starts everything needed for local development: PostgreSQL, local auth, API and web app.
import { execSync, spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { start } from './postgres.mjs';

const root = resolve(import.meta.dirname, '..');
start();
execSync('npx prisma migrate deploy', { cwd: resolve(root, 'server'), stdio: 'inherit' });
// A PORT set by the caller is meant for the web app; the API reads its own from server/.env.
const { PORT: _, ...env } = process.env;
// Sharing one stdin pipe between children can deadlock on Windows.
const stdio = ['ignore', 'inherit', 'inherit'];
const kids = [
  spawn(process.execPath, ['dev/supabase-auth.mjs'], { cwd: root, stdio, env }),
  spawn('npm run dev -w server', { cwd: root, stdio, env, shell: true }),
  spawn('npm run dev -w web', { cwd: root, stdio, env, shell: true }),
];
const stop = () => { kids.forEach((k) => k.kill()); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
