// Runs a private PostgreSQL cluster for local development in .devdata/pg using
// the PostgreSQL binaries already installed on this machine. It never touches
// your system PostgreSQL service. Set PG_BIN if the binaries are not found.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dataDir = join(root, '.devdata', 'pg');
const port = process.env.DEV_PG_PORT || '54329';
const ext = process.platform === 'win32' ? '.exe' : '';

function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const bases = ['C:/Program Files/PostgreSQL', '/usr/lib/postgresql'];
  for (const base of bases) {
    if (!existsSync(base)) continue;
    const versions = readdirSync(base).filter((v) => Number(v) >= 15).sort((a, b) => Number(b) - Number(a));
    for (const v of versions) if (existsSync(join(base, v, 'bin', `initdb${ext}`))) return join(base, v, 'bin');
  }
  for (const dir of ['/opt/homebrew/opt/postgresql@17/bin', '/opt/homebrew/opt/postgresql@16/bin', '/usr/local/bin'])
    if (existsSync(join(dir, 'initdb'))) return dir;
  throw new Error('PostgreSQL 15+ binaries not found. Install PostgreSQL or set PG_BIN.');
}

const bin = findBin();
const exe = (name) => join(bin, name + ext);
const running = () => spawnSync(exe('pg_ctl'), ['-D', dataDir, 'status']).status === 0;

export function start() {
  if (!existsSync(join(dataDir, 'PG_VERSION'))) {
    mkdirSync(dataDir, { recursive: true });
    execFileSync(exe('initdb'), ['-D', dataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C'], { stdio: 'inherit' });
  }
  if (!running()) {
    execFileSync(exe('pg_ctl'), ['-D', dataDir, '-l', join(root, '.devdata', 'pg.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`, '-w', 'start'], { stdio: 'ignore' });
  }
  for (const db of ['lab5', 'lab5_test']) spawnSync(exe('createdb'), ['-h', '127.0.0.1', '-p', port, '-U', 'postgres', db]);
  console.log(`PostgreSQL ready on 127.0.0.1:${port} (databases lab5, lab5_test)`);
}

export function stop() {
  if (running()) execFileSync(exe('pg_ctl'), ['-D', dataDir, '-m', 'fast', 'stop'], { stdio: 'inherit' });
}

if (process.argv[2] === 'start') start();
if (process.argv[2] === 'stop') stop();
