import { parse } from 'csv-parse/sync';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { actorOf, audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { idParam, optionalText, pageQuery } from '../lib/util.js';
import { requireAdmin, requireStaff } from '../middleware/auth.js';
import { issueInclude, withCode } from './stock.js';

export const students = Router();
students.use(requireStaff);

const studentBody = z.object({
  niatId: z.string().trim().toUpperCase().min(3, 'NIAT ID is required').max(30),
  name: z.string().trim().min(2, 'Name is required').max(120),
  // Only needed for a login.
  email: z.string().trim().toLowerCase().refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email').nullish().transform((v) => v || null),
  phone: optionalText(20),
  department: optionalText(80),
  year: z.coerce.number('Year must be a number').int().min(1, 'Year must be 1 to 4').max(4, 'Year must be 1 to 4'),
});

students.get('/', async (req, res) => {
  const q = pageQuery.extend({
    active: z.enum(['true', 'false', 'all']).default('true'), holding: z.enum(['true']).optional(), year: z.coerce.number().int().min(1).max(4).optional(), projectId: z.uuid().optional(),
  }).parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where: Prisma.StudentWhereInput = {
    ...(q.active !== 'all' && { isActive: q.active === 'true' }),
    ...(q.year && { year: q.year }),
    ...(q.holding && { issues: { some: { outstandingQty: { gt: 0 } } } }),
    ...(q.projectId && { memberships: { some: { projectId: q.projectId, leftAt: null } } }),
    ...(q.search && { OR: [{ niatId: contains }, { name: contains }, { email: contains }] }),
  };
  const [rows, total] = await Promise.all([
    prisma.student.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.student.count({ where }),
  ]);
  const held = await prisma.componentIssue.groupBy({
    by: ['studentId'], where: { studentId: { in: rows.map((r) => r.id) }, outstandingQty: { gt: 0 } }, _sum: { outstandingQty: true },
  });
  const byId = new Map(held.map((h) => [h.studentId, h._sum.outstandingQty ?? 0]));
  res.json({ items: rows.map((r) => ({ ...r, holding: byId.get(r.id) ?? 0 })), total });
});

export async function studentProfile(id: string) {
  const s = await prisma.student.findUnique({
    where: { id },
    include: {
      memberships: { where: { leftAt: null }, include: { project: { include: { members: { where: { leftAt: null }, include: { student: { select: { id: true, name: true, niatId: true } } } } } } } },
      issues: { include: issueInclude, orderBy: { issuedAt: 'desc' } },
      user: { select: { isActive: true } },
    },
  });
  if (!s) throw notFound('Student');
  const { memberships, issues, user, userId: _, ...rest } = s;
  return {
    ...rest, hasLogin: !!user,
    projects: memberships.map((m) => ({ ...m.project, isLead: m.isLead })),
    issues: issues.map(withCode),
  };
}

students.get('/:id', async (req, res) => res.json(await studentProfile(idParam.parse(req.params).id)));

// Managing student records is the Super Admin task; coordinators view them.
students.post('/', requireAdmin, async (req, res) => {
  const s = await prisma.student.create({ data: studentBody.parse(req.body) });
  await audit(prisma, actorOf(req), 'student.create', 'student', s.id, s);
  res.status(201).json(s);
});

students.put('/:id', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = studentBody.extend({ isActive: z.boolean() }).parse(req.body);
  const before = await prisma.student.findUnique({ where: { id } });
  if (!before) throw notFound('Student');
  if (before.userId && before.email !== data.email) throw conflict('This student signs in with their email address, so it cannot be changed here');
  if (before.isActive && !data.isActive && (await prisma.componentIssue.count({ where: { studentId: id, outstandingQty: { gt: 0 } } })))
    throw conflict('This student still holds components. Record their returns first.');
  const s = await prisma.student.update({ where: { id }, data });
  await audit(prisma, actorOf(req), 'student.update', 'student', id, { before, after: s });
  res.json(s);
});

const ALIASES: Record<string, string> = {
  niat_id: 'niatId', niatid: 'niatId', id: 'niatId', student_id: 'niatId', name: 'name', student_name: 'name', full_name: 'name',
  email: 'email', email_address: 'email', phone: 'phone', contact: 'phone', contact_number: 'phone', mobile: 'phone',
  department: 'department', dept: 'department', branch: 'department', year: 'year',
};
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 } });

/** With ?commit=false (the default) nothing is written: it returns what would happen. */
students.post('/import', requireAdmin, csvUpload.single('file'), async (req, res) => {
  const commit = req.query.commit === 'true';
  if (!req.file) throw badRequest('Choose a CSV file');
  let records: Record<string, string>[];
  try {
    records = parse(req.file.buffer, {
      bom: true, trim: true, skip_empty_lines: true, relax_column_count: true,
      columns: (h: string[]) => h.map((c) => ALIASES[c.toLowerCase().trim().replace(/[\s-]+/g, '_')] ?? c),
    });
  } catch {
    throw badRequest('That file could not be read as CSV');
  }
  if (!records.length) throw badRequest('The file has no student rows');
  if (records.length > 5000) throw badRequest('Import at most 5000 students at a time');
  const missing = ['niatId', 'name', 'year'].filter((k) => !(k in records[0]!));
  if (missing.length) throw badRequest(`Missing columns: ${missing.map((m) => (m === 'niatId' ? 'niat_id' : m)).join(', ')}`);

  const existing = await prisma.student.findMany({ select: { niatId: true, email: true } });
  const ids = new Set(existing.map((s) => s.niatId));
  const emails = new Set(existing.flatMap((s) => s.email?.toLowerCase() ?? []));
  const valid: z.infer<typeof studentBody>[] = [];
  const errors: { row: number; niatId: string; message: string }[] = [];
  let skipped = 0;
  records.forEach((r, i) => {
    const row = i + 2;
    const p = studentBody.safeParse(r);
    if (!p.success) return void errors.push({ row, niatId: r.niatId ?? '', message: p.error.issues[0]!.message });
    if (ids.has(p.data.niatId)) return void skipped++;
    if (p.data.email && emails.has(p.data.email)) return void errors.push({ row, niatId: p.data.niatId, message: 'Email is used by another student' });
    ids.add(p.data.niatId);
    if (p.data.email) emails.add(p.data.email);
    valid.push(p.data);
  });
  if (commit && valid.length) {
    await prisma.$transaction(async (tx) => {
      await tx.student.createMany({ data: valid });
      await audit(tx, actorOf(req), 'student.import', 'student', 'bulk', { count: valid.length, niatIds: valid.map((v) => v.niatId) });
    });
  }
  res.json({ committed: commit, valid: valid.length, skipped, errors });
});
