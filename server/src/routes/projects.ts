import { Router } from 'express';
import { z } from 'zod';
import { prisma, type Tx } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ProjectStatus } from '../generated/prisma/enums.js';
import { actorOf, audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { dateString, idParam, optionalDate, optionalText, pageQuery } from '../lib/util.js';
import { requireStaff } from '../middleware/auth.js';
import { notify, staffIds } from '../services/notifications.js';
import { issueInclude, withCode } from './stock.js';

export const projects = Router();
projects.use(requireStaff);

const body = z.object({
  name: z.string().trim().min(2).max(150), description: optionalText(5000), mentorName: optionalText(120),
  startDate: dateString.transform((d) => new Date(d)), expectedEndDate: optionalDate, status: z.enum(ProjectStatus),
  members: z.array(z.object({ studentId: z.uuid(), isLead: z.boolean().default(false) })).min(1, 'Add at least one student').max(50),
}).refine((p) => !p.expectedEndDate || p.expectedEndDate >= p.startDate, { path: ['expectedEndDate'], message: 'Completion date is before the start date' });

projects.get('/', async (req, res) => {
  const q = pageQuery.extend({
    status: z.enum(ProjectStatus).optional(), studentId: z.uuid().optional(), holding: z.enum(['true']).optional(),
  }).parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where: Prisma.ProjectWhereInput = {
    status: q.status,
    ...(q.studentId && { members: { some: { studentId: q.studentId, leftAt: null } } }),
    ...(q.holding && { issues: { some: { outstandingQty: { gt: 0 } } } }),
    ...(q.search && { OR: [{ name: contains }, { code: contains }, { mentorName: contains }, { members: { some: { student: { OR: [{ name: contains }, { niatId: contains }] } } } }] }),
  };
  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where, orderBy: { seq: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      include: { members: { where: { leftAt: null }, include: { student: { select: { id: true, name: true, niatId: true } } } } },
    }),
    prisma.project.count({ where }),
  ]);
  const held = await prisma.componentIssue.groupBy({
    by: ['projectId'], where: { projectId: { in: rows.map((r) => r.id) }, outstandingQty: { gt: 0 } }, _sum: { outstandingQty: true },
  });
  const byId = new Map(held.map((h) => [h.projectId, h._sum.outstandingQty ?? 0]));
  res.json({ items: rows.map((r) => ({ ...r, holding: byId.get(r.id) ?? 0 })), total });
});

projects.get('/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const p = await prisma.project.findUnique({
    where: { id },
    include: {
      members: { orderBy: [{ isLead: 'desc' }, { joinedAt: 'asc' }], include: { student: { select: { id: true, name: true, niatId: true, department: true, year: true } } } },
      updates: { orderBy: { createdAt: 'desc' }, include: { author: { select: { fullName: true } } } },
      images: { orderBy: { createdAt: 'desc' }, select: { id: true, fileId: true } },
      issues: { orderBy: { issuedAt: 'desc' }, include: issueInclude },
      createdBy: { select: { fullName: true } },
    },
  });
  if (!p) throw notFound('Project');
  res.json({ ...p, issues: p.issues.map(withCode) });
});

async function onStatus(tx: Tx, project: { id: string; name: string; status: ProjectStatus }, previous: ProjectStatus | null) {
  if (project.status !== 'COMPLETED' || previous === 'COMPLETED') return;
  const members = await tx.projectMember.findMany({ where: { projectId: project.id, leftAt: null }, include: { student: true } });
  const held = await tx.componentIssue.aggregate({ where: { projectId: project.id }, _sum: { outstandingQty: true } });
  const left = held._sum.outstandingQty ?? 0;
  const note = left ? ` ${left} components are still to be returned.` : ' All components are accounted for.';
  const alert = { type: 'PROJECT_COMPLETED' as const, title: `Project completed: ${project.name}`, body: `Marked completed.${note}` };
  await notify(tx, await staffIds(tx), { ...alert, link: `/projects/${project.id}` });
  await notify(tx, members.map((m) => m.student.userId), { ...alert, link: '/' });
}

projects.post('/', async (req, res) => {
  const { members, ...data } = body.parse(req.body);
  const created = await prisma.$transaction(async (tx) => {
    const [{ n }] = await tx.$queryRaw<[{ n: number }]>`SELECT nextval(pg_get_serial_sequence('projects', 'seq'))::int AS n`;
    const p = await tx.project.create({
      data: {
        ...data, seq: n, code: `PRJ-${String(n).padStart(4, '0')}`, createdById: req.user!.id,
        completedAt: data.status === 'COMPLETED' ? new Date() : null, members: { create: members },
      },
    });
    await audit(tx, actorOf(req), 'project.create', 'project', p.id, { code: p.code, name: p.name });
    await onStatus(tx, p, null);
    return p;
  });
  res.status(201).json(created);
});

async function syncMembers(tx: Tx, projectId: string, wanted: { studentId: string; isLead: boolean }[]) {
  const current = await tx.projectMember.findMany({ where: { projectId, leftAt: null }, include: { student: true } });
  const keep = new Set(wanted.map((w) => w.studentId));
  for (const m of current.filter((c) => !keep.has(c.studentId))) {
    if (await tx.componentIssue.count({ where: { projectId, studentId: m.studentId, outstandingQty: { gt: 0 } } }))
      throw conflict(`${m.student.name} still holds components for this project. Record their returns first.`);
    await tx.projectMember.update({ where: { projectId_studentId: { projectId, studentId: m.studentId } }, data: { leftAt: new Date() } });
  }
  for (const w of wanted)
    await tx.projectMember.upsert({
      where: { projectId_studentId: { projectId, studentId: w.studentId } },
      create: { projectId, ...w }, update: { isLead: w.isLead, leftAt: null },
    });
}

async function lockProject(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM projects WHERE id = ${id}::uuid FOR UPDATE`;
  const p = await tx.project.findUnique({ where: { id } });
  if (!p) throw notFound('Project');
  return p;
}

projects.put('/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { updatedAt } = z.object({ updatedAt: z.coerce.date() }).parse(req.body);
  const { members, ...data } = body.parse(req.body);
  const updated = await prisma.$transaction(async (tx) => {
    const before = await lockProject(tx, id);
    if (before.updatedAt.getTime() !== updatedAt.getTime())
      throw conflict('Someone else edited this project after you opened it. Reload to see their changes.', 'STALE');
    await syncMembers(tx, id, members);
    return applyUpdate(tx, before, data, actorOf(req));
  });
  res.json(updated);
});

async function applyUpdate(tx: Tx, before: Prisma.ProjectGetPayload<object>, data: Prisma.ProjectUpdateInput & { status: ProjectStatus }, actor: Actor) {
  const completedAt = data.status === 'COMPLETED' ? (before.completedAt ?? new Date()) : null;
  const p = await tx.project.update({ where: { id: before.id }, data: { ...data, completedAt } });
  await audit(tx, actor, 'project.update', 'project', p.id, { before, after: p });
  await onStatus(tx, p, before.status);
  return p;
}

projects.patch('/:id/status', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { status } = z.object({ status: z.enum(ProjectStatus) }).parse(req.body);
  res.json(await prisma.$transaction(async (tx) => applyUpdate(tx, await lockProject(tx, id), { status }, actorOf(req))));
});

projects.post('/:id/updates', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { body: text } = z.object({ body: z.string().trim().min(1, 'Write something first').max(5000) }).parse(req.body);
  res.status(201).json(await prisma.projectUpdate.create({ data: { projectId: id, authorId: req.user!.id, body: text } }));
});

projects.post('/:id/images', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { fileId } = z.object({ fileId: z.uuid() }).parse(req.body);
  if ((await prisma.projectImage.count({ where: { projectId: id } })) >= 20) throw badRequest('A project can have up to 20 images');
  res.status(201).json(await prisma.projectImage.create({ data: { projectId: id, fileId } }));
});

projects.delete('/:id/images/:imageId', async (req, res) => {
  const { id, imageId } = z.object({ id: z.uuid(), imageId: z.uuid() }).parse(req.params);
  const image = await prisma.projectImage.findFirst({ where: { id: imageId, projectId: id } });
  if (!image) throw notFound('Image');
  await prisma.storedFile.delete({ where: { id: image.fileId } });
  res.status(204).end();
});
