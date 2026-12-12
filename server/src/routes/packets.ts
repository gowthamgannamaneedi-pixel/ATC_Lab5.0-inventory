import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PacketStatus } from '../generated/prisma/enums.js';
import { actorOf, audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { idParam, optionalId, optionalText, pageQuery } from '../lib/util.js';
import { requireInventoryEditor, requireStaff } from '../middleware/auth.js';
import { createPackets, requestAdjustment, voidPacket, writeOff } from '../services/inventory.js';
import { labelsPdf, packetUrl } from '../services/labels.js';

export const packets = Router();
packets.use(requireStaff);

packets.get('/', async (req, res) => {
  const q = pageQuery.extend({
    status: z.enum(PacketStatus).optional(),
    componentId: z.uuid().optional(),
    boxId: z.uuid().optional(),
    available: z.enum(['true']).optional(),
    sort: z.enum(['code', 'createdAt', 'availableQty']).default('createdAt'),
    dir: z.enum(['asc', 'desc']).default('desc'),
  }).parse(req.query);
  const where: Prisma.PacketWhereInput = {
    voidedAt: null, status: q.status, componentId: q.componentId, storageBoxId: q.boxId,
    ...(q.available && { availableQty: { gt: 0 } }),
    ...(q.search && {
      OR: [
        { code: { contains: q.search, mode: 'insensitive' } },
        { component: { name: { contains: q.search, mode: 'insensitive' } } },
      ],
    }),
  };
  const [items, total] = await Promise.all([
    prisma.packet.findMany({
      where, orderBy: [{ [q.sort]: q.dir }, { code: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
      omit: { qrToken: true }, include: { component: { select: { id: true, name: true, unit: true, imageId: true } }, storageBox: true },
    }),
    prisma.packet.count({ where }),
  ]);
  res.json({ items, total });
});

/** Resolves a scanned QR token, or a typed Packet ID, to a packet. */
packets.get('/lookup', async (req, res) => {
  const { code } = z.object({ code: z.string().trim().min(3).max(200) }).parse(req.query);
  const packet = await prisma.packet.findFirst({
    where: { OR: [{ qrToken: code }, { code: code.toUpperCase() }] }, select: { id: true, code: true, voidedAt: true },
  });
  if (!packet) throw notFound('Packet');
  if (packet.voidedAt) throw conflict(`${packet.code} has been removed from the register`);
  res.json({ id: packet.id, code: packet.code });
});

packets.post('/', requireInventoryEditor, async (req, res) => {
  const body = z.object({
    componentId: z.uuid(), count: z.coerce.number().int().min(1).max(200),
    quantity: z.coerce.number().int().min(1).max(100_000), storageBoxId: optionalId, notes: optionalText(500),
  }).parse(req.body);
  res.status(201).json(await createPackets(body, actorOf(req)));
});

packets.post('/labels', async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.uuid()).min(1).max(420) }).parse(req.body);
  const rows = await prisma.packet.findMany({ where: { id: { in: ids }, voidedAt: null }, include: { component: true, storageBox: true } });
  if (!rows.length) throw notFound('Packet');
  rows.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const pdf = await labelsPdf(rows.map((p) => ({
    code: p.code, qrToken: p.qrToken, component: p.component.name, quantity: `${p.initialQty} ${p.component.unit}`, box: p.storageBox?.code ?? null,
  })));
  res.type('application/pdf').attachment('packet-labels.pdf');
  pdf.pipe(res);
});

packets.get('/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const packet = await prisma.packet.findUnique({
    where: { id },
    include: {
      component: { include: { category: true } }, storageBox: true,
      issues: {
        orderBy: { issuedAt: 'desc' },
        include: {
          student: { select: { id: true, name: true, niatId: true } }, project: { select: { id: true, name: true, code: true } },
          issuedBy: { select: { fullName: true } }, returns: { orderBy: { returnedAt: 'desc' }, select: { returnedAt: true } },
        },
      },
      adjustments: { where: { status: 'PENDING' }, include: { requestedBy: { select: { fullName: true } } } },
    },
  });
  if (!packet) throw notFound('Packet');
  res.json({ ...packet, qrUrl: packetUrl(packet.qrToken) });
});

packets.patch('/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const data = z.object({ storageBoxId: optionalId, notes: optionalText(500) }).parse(req.body);
  const before = await prisma.packet.findUnique({ where: { id } });
  if (!before || before.voidedAt) throw notFound('Packet');
  const p = await prisma.packet.update({ where: { id }, data });
  await audit(prisma, actorOf(req), 'packet.update', 'packet', id, { before: { storageBoxId: before.storageBoxId, notes: before.notes }, after: data });
  res.json({ id: p.id });
});

packets.delete('/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(req.body ?? {});
  await voidPacket(id, reason, actorOf(req));
  res.status(204).end();
});

const reason = z.string().trim().min(3, 'Give a short reason').max(500);

packets.post('/:id/write-off', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({
    type: z.enum(['DAMAGE', 'LOSS', 'CONSUME']), quantity: z.coerce.number().int().min(1), reason, expectedVersion: z.number().int(),
  }).parse(req.body);
  await writeOff(id, b.type, b.quantity, b.reason, b.expectedVersion, actorOf(req));
  res.status(201).json({ ok: true });
});

packets.post('/:id/adjustments', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = z.object({
    kind: z.enum(['CORRECTION', 'REPAIRED', 'RECOVERED']), delta: z.coerce.number().int(), reason, expectedVersion: z.number().int(),
  }).parse(req.body);
  const adj = await requestAdjustment({ packetId: id, ...b }, actorOf(req), req.user!.role === 'SUPER_ADMIN');
  res.status(201).json(adj);
});
