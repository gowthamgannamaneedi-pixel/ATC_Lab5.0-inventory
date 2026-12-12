import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db.js';
import { UserRole } from '../generated/prisma/enums.js';
import { actorOf, audit } from '../lib/audit.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { idParam, pageQuery } from '../lib/util.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { requireAdmin, requireRole, requireStaff } from '../middleware/auth.js';
import { scanDueDates } from '../services/notifications.js';
import { studentProfile } from './students.js';

export const account = Router();

// --- Signed-in user --------------------------------------------------------
account.get('/me', (req, res) => {
  const { id, email, fullName, role, canAddInventory } = req.user!;
  res.json({ id, email, fullName, role, canAddInventory: role === 'SUPER_ADMIN' || canAddInventory });
});

/** A student's own data. The student id comes from the session, never from the request. */
account.get('/me/student', requireRole('STUDENT'), async (req, res) => {
  const s = await prisma.student.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  if (!s) throw notFound('Student profile');
  res.json(await studentProfile(s.id));
});

// --- Notifications ---------------------------------------------------------
account.get('/notifications', async (req, res) => {
  const q = pageQuery.extend({ unread: z.enum(['true']).optional() }).parse(req.query);
  await scanDueDates().catch((e) => console.error('Due date scan failed', e));
  const userId = req.user!.id;
  const where = { userId, ...(q.unread && { readAt: null }) };
  const [items, total, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  res.json({ items, total, unread });
});
account.post('/notifications/read', async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.uuid()).max(200).optional() }).parse(req.body ?? {});
  await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null, ...(ids && { id: { in: ids } }) }, data: { readAt: new Date() } });
  res.status(204).end();
});

// --- Users (Super Admin) ---------------------------------------------------
const publicUser = { id: true, email: true, fullName: true, role: true, canAddInventory: true, isActive: true, createdAt: true, student: { select: { id: true, niatId: true } } };

account.get('/users', requireAdmin, async (req, res) => {
  const q = pageQuery.extend({ role: z.enum(UserRole).optional() }).parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where = { role: q.role, ...(q.search && { OR: [{ fullName: contains }, { email: contains }] }) };
  const [items, total] = await Promise.all([
    prisma.user.findMany({ where, select: publicUser, orderBy: [{ role: 'asc' }, { fullName: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.user.count({ where }),
  ]);
  res.json({ items, total });
});

/** There is one Super Admin, set with scripts/create-admin.ts, so the API never grants that role. */
const password = z.string().min(10, 'Use at least 10 characters').max(72);

account.post('/users', requireAdmin, async (req, res) => {
  const b = z.discriminatedUnion('role', [
    z.object({
      role: z.literal('LAB_COORDINATOR'), email: z.string().trim().toLowerCase().pipe(z.email()),
      fullName: z.string().trim().min(2).max(120), canAddInventory: z.boolean().default(false), password,
    }),
    z.object({ role: z.literal('STUDENT'), studentId: z.uuid(), password }),
  ]).parse(req.body);

  let profile;
  if (b.role === 'STUDENT') {
    const s = await prisma.student.findUnique({ where: { id: b.studentId } });
    if (!s) throw notFound('Student');
    if (s.userId) throw conflict('This student already has a login');
    if (!s.email) throw badRequest('Add an email address for this student first. They sign in with it.');
    profile = { email: s.email, fullName: s.name, role: b.role, canAddInventory: false, studentId: s.id };
  } else profile = { email: b.email, fullName: b.fullName, role: b.role, canAddInventory: b.canAddInventory, studentId: null };
  if (await prisma.user.count({ where: { email: profile.email } })) throw conflict('That email address is already in use');

  // email_confirm: the Super Admin vouches for the address, so no code or link is emailed and the login works at once.
  const { data, error } = await supabaseAdmin.auth.admin.createUser({ email: profile.email, password: b.password, email_confirm: true });
  if (error) {
    if (error.status && error.status < 500) throw new AppError(error.status === 422 ? 409 : 400, 'AUTH_PROVIDER', error.message);
    throw new AppError(502, 'AUTH_PROVIDER', 'The sign-in service did not respond. No account was created.');
  }
  const { studentId, ...fields } = profile;
  try {
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({ data: { id: data.user.id, ...fields } });
      if (studentId) await tx.student.update({ where: { id: studentId }, data: { userId: u.id } });
      await audit(tx, actorOf(req), 'user.create', 'user', u.id, { email: u.email, role: u.role });
      return u;
    });
    res.status(201).json({ id: user.id });
  } catch (e) {
    await supabaseAdmin.auth.admin.deleteUser(data.user.id);
    throw e;
  }
});

account.patch('/users/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.strictObject({
    fullName: z.string().trim().min(2).max(120).optional(),
    canAddInventory: z.boolean().optional(), isActive: z.boolean().optional(),
  }).parse(req.body);
  if (id === req.user!.id && b.isActive === false) throw forbidden('You cannot remove your own access');
  const before = await prisma.user.findUnique({ where: { id } });
  if (!before) throw notFound('User');
  const u = await prisma.user.update({ where: { id }, data: b, select: publicUser });
  await audit(prisma, actorOf(req), 'user.update', 'user', id, { before: { isActive: before.isActive, canAddInventory: before.canAddInventory }, after: b });
  res.json(u);
});

account.post('/users/:id/password', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({ password }).parse(req.body);
  if (!(await prisma.user.count({ where: { id } }))) throw notFound('User');
  const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password: b.password, email_confirm: true });
  if (error) throw new AppError(502, 'AUTH_PROVIDER', error.message);
  await audit(prisma, actorOf(req), 'user.password_reset', 'user', id);
  res.status(204).end();
});

account.get('/audit-logs', requireAdmin, async (req, res) => {
  const q = pageQuery.parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where = q.search ? { OR: [{ action: contains }, { entityType: contains }, { user: { fullName: contains } }] } : {};
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, include: { user: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where }),
  ]);
  res.json({ items, total });
});

// --- Images ----------------------------------------------------------------
const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });

/** Trusts the bytes, not the browser-supplied content type. */
function sniffImage(b: Buffer) {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

account.post('/files', requireStaff, imageUpload.single('file'), async (req, res) => {
  const type = req.file && sniffImage(req.file.buffer);
  if (!type) throw badRequest('Upload a JPEG, PNG or WebP image');
  const f = await prisma.storedFile.create({ data: { contentType: type, data: new Uint8Array(req.file!.buffer) }, select: { id: true } });
  res.status(201).json(f);
});
