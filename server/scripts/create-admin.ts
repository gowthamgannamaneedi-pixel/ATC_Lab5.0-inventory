/**
 * Creates the first Super Admin. Reads ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD
 * from the environment. If the email already has a Supabase login, that login is
 * linked and its password is left alone.
 */
import { prisma } from '../src/db.js';
import { supabaseAdmin } from '../src/lib/supabase.js';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const fullName = process.env.ADMIN_NAME?.trim() || 'Lab Admin';
const password = process.env.ADMIN_PASSWORD;
if (!email) throw new Error('Set ADMIN_EMAIL (and ADMIN_PASSWORD for a new login)');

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
  if (!password || password.length < 10) throw new Error('Set ADMIN_PASSWORD to at least 10 characters');
  const { data, error } = await supabaseAdmin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  id = data.user.id;
}
const admin = { role: 'SUPER_ADMIN' as const, isActive: true };
await prisma.user.upsert({ where: { id }, create: { id, email, fullName, ...admin }, update: admin });
console.log(`${email} is a Super Admin`);
await prisma.$disconnect();
