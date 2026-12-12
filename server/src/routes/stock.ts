import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { TransactionType } from '../generated/prisma/enums.js';
import { actorOf } from '../lib/audit.js';
import { dateString, idParam, issueCode, labToday, optionalDate, optionalText, pageQuery, txnCode } from '../lib/util.js';
import { requireAdmin, requireStaff } from '../middleware/auth.js';
import { issueComponents, recordReturn, reviewAdjustment } from '../services/inventory.js';
import { dayRange } from '../services/dates.js';

export const stock = Router();
stock.use(['/issues', '/returns', '/transactions', '/adjustments'], requireStaff);

export const issueInclude = {
  packet: { select: { id: true, code: true } },
  component: { select: { id: true, code: true, name: true, unit: true } },
  student: { select: { id: true, name: true, niatId: true } },
  project: { select: { id: true, code: true, name: true } },
  issuedBy: { select: { fullName: true } },
  returns: { orderBy: { returnedAt: 'desc' }, include: { receivedBy: { select: { fullName: true } } } },
} satisfies Prisma.ComponentIssueInclude;

export const withCode = <T extends { seq: number; outstandingQty: number; dueDate: Date | null }>(i: T) => ({
  ...i, code: issueCode(i.seq),
  overdue: i.outstandingQty > 0 && !!i.dueDate && i.dueDate.toISOString().slice(0, 10) < labToday(),
});

stock.get('/issues', async (req, res) => {
  const q = pageQuery.extend({
    studentId: z.uuid().optional(), packetId: z.uuid().optional(), projectId: z.uuid().optional(), componentId: z.uuid().optional(),
    open: z.enum(['true', 'false']).optional(), overdue: z.enum(['true']).optional(),
  }).parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where: Prisma.ComponentIssueWhereInput = {
    studentId: q.studentId, packetId: q.packetId, projectId: q.projectId, componentId: q.componentId,
    ...(q.open && { outstandingQty: q.open === 'true' ? { gt: 0 } : 0 }),
    ...(q.overdue && { outstandingQty: { gt: 0 }, dueDate: { lt: new Date(labToday()) } }),
    ...(q.search && {
      OR: [
        { student: { OR: [{ name: contains }, { niatId: contains }] } }, { component: { name: contains } },
        { packet: { code: contains } }, { project: { name: contains } },
      ],
    }),
  };
  const [items, total] = await Promise.all([
    prisma.componentIssue.findMany({ where, include: issueInclude, orderBy: { issuedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.componentIssue.count({ where }),
  ]);
  res.json({ items: items.map(withCode), total });
});

stock.post('/issues', async (req, res) => {
  const body = z.object({
    clientRequestId: z.uuid(), packetId: z.uuid(), studentId: z.uuid(), projectId: z.uuid(),
    quantity: z.coerce.number().int().min(1), dueDate: optionalDate, notes: optionalText(500),
  }).refine((b) => !b.dueDate || b.dueDate.toISOString().slice(0, 10) >= labToday(), { path: ['dueDate'], message: 'Return date cannot be in the past' }).parse(req.body);
  const issue = await issueComponents(body, actorOf(req));
  res.status(201).json({ ...issue, code: issueCode(issue.seq) });
});

const qty = z.coerce.number().int().min(0).default(0);
stock.post('/returns', async (req, res) => {
  const body = z.object({
    clientRequestId: z.uuid(), issueId: z.uuid(), returnedQty: qty, consumedQty: qty, damagedQty: qty, lostQty: qty, notes: optionalText(500),
  }).parse(req.body);
  res.status(201).json(await recordReturn(body, actorOf(req)));
});

stock.get('/transactions', async (req, res) => {
  const q = pageQuery.extend({
    packetId: z.uuid().optional(), componentId: z.uuid().optional(), projectId: z.uuid().optional(), studentId: z.uuid().optional(),
    type: z.enum(TransactionType).optional(), from: dateString.optional(), to: dateString.optional(),
  }).parse(req.query);
  const contains = { contains: q.search, mode: 'insensitive' as const };
  const where: Prisma.InventoryTransactionWhereInput = {
    packetId: q.packetId, componentId: q.componentId, projectId: q.projectId, studentId: q.studentId, type: q.type,
    createdAt: dayRange(q.from, q.to),
    ...(q.search && {
      OR: [
        { packet: { code: contains } }, { component: { name: contains } },
        { student: { OR: [{ name: contains }, { niatId: contains }] } }, { project: { name: contains } },
      ],
    }),
  };
  const [items, total] = await Promise.all([
    prisma.inventoryTransaction.findMany({
      where, orderBy: { seq: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      include: {
        packet: { select: { id: true, code: true } }, component: { select: { id: true, name: true, unit: true } },
        student: { select: { id: true, name: true, niatId: true } }, project: { select: { id: true, name: true, code: true } },
        performedBy: { select: { fullName: true } },
      },
    }),
    prisma.inventoryTransaction.count({ where }),
  ]);
  res.json({ items: items.map((t) => ({ ...t, code: txnCode(t.seq) })), total });
});

stock.get('/adjustments', async (req, res) => {
  const q = pageQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }).parse(req.query);
  const where = { status: q.status };
  const [items, total] = await Promise.all([
    prisma.inventoryAdjustment.findMany({
      where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      include: {
        packet: { select: { id: true, code: true, availableQty: true, component: { select: { name: true, unit: true } } } },
        requestedBy: { select: { fullName: true } }, reviewedBy: { select: { fullName: true } },
      },
    }),
    prisma.inventoryAdjustment.count({ where }),
  ]);
  res.json({ items, total });
});

stock.post('/adjustments/:id/review', requireAdmin, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { approve, note } = z.object({ approve: z.boolean(), note: optionalText(500) }).parse(req.body);
  res.json(await reviewAdjustment(id, approve, note, actorOf(req)));
});
