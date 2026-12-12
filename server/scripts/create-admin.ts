/**
 * Sets the Super Admin. There is only ever one, so when someone already holds the role this stops,
 * unless ADMIN_REPLACE=yes: then the previous one becomes a Lab Coordinator.
 * Asks for the password without showing it, so it never lands in a file or the command history.
 * ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD can be set instead for unattended use. If the email
 * already has a Supabase login, that login is linked and its password is left alone.
 */
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { prisma } from '../src/db.js';
import { supabaseAdmin } from '../src/lib/supabase.js';

let hidden = false;
const screen = new Writable({ write(chunk, _enc, done) { if (!hidden) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output: screen, terminal: process.stdin.isTTY });
async function askSecret(label: string) {
  process.stdout.write(label);
  hidden = true;
  const answer = await rl.question('');
  hidden = false;
  process.stdout.write('\n');
  return answer;
}

const email = (process.env.ADMIN_EMAIL || (await rl.question('Super Admin email: '))).trim().toLowerCase();
const fullName = process.env.ADMIN_NAME?.trim() || 'Lab Admin';
if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('That is not an email address');

const current = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } });
if (current && current.email !== email && process.env.ADMIN_REPLACE !== 'yes')
  throw new Error(`${current.email} is already the Super Admin. Set ADMIN_REPLACE=yes to hand the role over.`);

async function findLogin() {
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit || data.users.length < 200) return hit?.id;
  }
}

let id = await findLogin();
if (!id) {
  const password = process.env.ADMIN_PASSWORD || (await askSecret('Choose a password, at least 10 characters (it stays hidden): '));
  if (password.length < 10) throw new Error('Use at least 10 characters. Nothing was created.');
  if (!process.env.ADMIN_PASSWORD && password !== (await askSecret('Type it again: '))) throw new Error('The two passwords do not match. Nothing was created.');
  const { data, error } = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  id = data.user.id;
}
const admin = { role: 'SUPER_ADMIN' as const, isActive: true };
await prisma.$transaction(async (tx) => {
  await tx.user.updateMany({ where: { role: 'SUPER_ADMIN', id: { not: id } }, data: { role: 'LAB_COORDINATOR' } });
  await tx.user.upsert({ where: { id }, create: { id: id!, email, fullName, ...admin }, update: admin });
});
console.log(`${email} is the Super Admin`);
rl.close();
await prisma.$disconnect();
