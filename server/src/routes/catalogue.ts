import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import { actorOf, audit } from '../lib/audit.js';
import { conflict, notFound } from '../lib/errors.js';
import { idParam, optionalId, optionalText, pageQuery } from '../lib/util.js';
import { requireInventoryEditor, requireStaff } from '../middleware/auth.js';
import { alertIfStockFell } from '../services/notifications.js';

export const catalogue = Router();
catalogue.use(['/components', '/categories', '/boxes'], requireStaff);

// --- Components ------------------------------------------------------------
const componentBody = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/, 'Use letters, numbers and single dashes').min(2).max(20),
  name: z.string().trim().min(2).max(120),
  description: optionalText(),
  categoryId: z.uuid('Choose a category'),
  imageId: optionalId,
  unit: z.string().trim().min(1).max(20).default('unit'),
  defaultPacketQty: z.coerce.number().int().min(1).max(100_000),
  minStock: z.coerce.number().int().min(0).max(1_000_000),
  storageBoxId: optionalId,
});

const SORTS: Record<string, Prisma.Sql> = {
  name: Prisma.sql`c.name`, code: Prisma.sql`c.code`, available: Prisma.sql`s.available_qty`,
  total: Prisma.sql`s.total_qty`, issued: Prisma.sql`s.issued_qty`, created: Prisma.sql`c.created_at`,
};

const selectComponent = Prisma.sql`
  SELECT c.id, c.code, c.name, c.description, c.unit, c.category_id AS "categoryId", cat.name AS "categoryName",
    c.image_id AS "imageId", c.default_packet_qty AS "defaultPacketQty", c.min_stock AS "minStock",
    c.storage_box_id AS "storageBoxId", b.code AS "boxCode", b.name AS "boxName", b.location AS "boxLocation",
    c.is_active AS "isActive", c.created_at AS "createdAt", c.updated_at AS "updatedAt",
    s.packet_count AS "packetCount", s.total_qty AS "totalQty", s.available_qty AS "availableQty", s.issued_qty AS "issuedQty",
    s.consumed_qty AS "consumedQty", s.damaged_qty AS "damagedQty", s.lost_qty AS "lostQty", s.returned_qty AS "returnedQty"
  FROM components c
  JOIN component_stock s ON s.component_id = c.id
  JOIN component_categories cat ON cat.id = c.category_id
  LEFT JOIN storage_boxes b ON b.id = c.storage_box_id`;

catalogue.get('/components', async (req, res) => {
  const q = pageQuery.extend({
    categoryId: z.uuid().optional(),
    stock: z.enum(['low', 'out', 'in']).optional(),
    archived: z.enum(['true', 'false']).default('false'),
    sort: z.string().default('name'),
    dir: z.enum(['asc', 'desc']).default('asc'),
  }).parse(req.query);
  const like = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
  const where = Prisma.join([
    Prisma.sql`c.is_active = ${q.archived !== 'true'}`,
    Prisma.sql`(c.name ILIKE ${like} OR c.code ILIKE ${like})`,
    ...(q.categoryId ? [Prisma.sql`c.category_id = ${q.categoryId}::uuid`] : []),
    ...(q.stock === 'low' ? [Prisma.sql`s.available_qty < c.min_stock`] : []),
    ...(q.stock === 'out' ? [Prisma.sql`s.available_qty = 0`] : []),
    ...(q.stock === 'in' ? [Prisma.sql`s.available_qty > 0`] : []),
  ], ' AND ');
  const dir = q.dir === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
  const [items, count] = await Promise.all([
    prisma.$queryRaw`${selectComponent} WHERE ${where} ORDER BY ${SORTS[q.sort] ?? SORTS.name!} ${dir}, c.code LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
    prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM components c JOIN component_stock s ON s.component_id = c.id WHERE ${where}`,
  ]);
  res.json({ items, total: count[0]!.n });
});

catalogue.get('/components/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);
  const rows = await prisma.$queryRaw<unknown[]>`${selectComponent} WHERE c.id = ${id}::uuid`;
  if (!rows[0]) throw notFound('Component');
  res.json(rows[0]);
});

catalogue.post('/components', requireInventoryEditor, async (req, res) => {
  const data = componentBody.parse(req.body);
  const created = await prisma.$transaction(async (tx) => {
    const c = await tx.component.create({ data });
    await audit(tx, actorOf(req), 'component.create', 'component', c.id, { code: c.code, name: c.name });
    return c;
  });
  res.status(201).json(created);
});

catalogue.put('/components/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const { updatedAt, ...data } = componentBody.extend({ updatedAt: z.coerce.date(), isActive: z.boolean().default(true) }).parse(req.body);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM components WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await tx.component.findUnique({ where: { id } });
    if (!before) throw notFound('Component');
    if (before.updatedAt.getTime() !== updatedAt.getTime())
      throw conflict('Someone else edited this component after you opened it. Reload to see their changes.', 'STALE');
    if (data.code !== before.code && before.packetSeq > 0) throw conflict('The component ID is printed on packet labels, so it cannot change once packets exist');
    const c = await tx.component.update({ where: { id }, data });
    // Raising the minimum can put a component into low stock without any movement.
    if (c.minStock > before.minStock) await alertIfStockFell(tx, id, Number.MAX_SAFE_INTEGER);
    await audit(tx, actorOf(req), 'component.update', 'component', id, { before, after: c });
    return c;
  });
  res.json(updated);
});

// --- Categories ------------------------------------------------------------
const categoryBody = z.object({ name: z.string().trim().min(2).max(60), description: optionalText(300) });

catalogue.get('/categories', async (_req, res) => {
  res.json(await prisma.componentCategory.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { components: true } } } }));
});
catalogue.post('/categories', requireInventoryEditor, async (req, res) => {
  const c = await prisma.componentCategory.create({ data: categoryBody.parse(req.body) });
  await audit(prisma, actorOf(req), 'category.create', 'category', c.id, c);
  res.status(201).json(c);
});
catalogue.put('/categories/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const c = await prisma.componentCategory.update({ where: { id }, data: categoryBody.parse(req.body) });
  await audit(prisma, actorOf(req), 'category.update', 'category', id, c);
  res.json(c);
});
catalogue.delete('/categories/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  if (await prisma.component.count({ where: { categoryId: id } })) throw conflict('Move its components to another category first');
  await prisma.componentCategory.delete({ where: { id } });
  await audit(prisma, actorOf(req), 'category.delete', 'category', id);
  res.status(204).end();
});

// --- Storage boxes ---------------------------------------------------------
const boxBody = z.object({
  code: z.string().trim().toUpperCase().min(1).max(20), name: z.string().trim().min(1).max(80),
  location: z.string().trim().min(1).max(120), description: optionalText(300),
});

catalogue.get('/boxes', async (_req, res) => {
  const boxes = await prisma.storageBox.findMany({ orderBy: { code: 'asc' } });
  const sums = await prisma.packet.groupBy({ by: ['storageBoxId'], where: { voidedAt: null }, _count: true, _sum: { availableQty: true } });
  const byBox = new Map(sums.map((s) => [s.storageBoxId, s]));
  res.json(boxes.map((b) => ({ ...b, packetCount: byBox.get(b.id)?._count ?? 0, availableQty: byBox.get(b.id)?._sum.availableQty ?? 0 })));
});
catalogue.post('/boxes', requireInventoryEditor, async (req, res) => {
  const b = await prisma.storageBox.create({ data: boxBody.parse(req.body) });
  await audit(prisma, actorOf(req), 'box.create', 'box', b.id, b);
  res.status(201).json(b);
});
catalogue.put('/boxes/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const b = await prisma.storageBox.update({ where: { id }, data: boxBody.parse(req.body) });
  await audit(prisma, actorOf(req), 'box.update', 'box', id, b);
  res.json(b);
});
catalogue.delete('/boxes/:id', requireInventoryEditor, async (req, res) => {
  const { id } = idParam.parse(req.params);
  const used = (await prisma.packet.count({ where: { storageBoxId: id } })) + (await prisma.component.count({ where: { storageBoxId: id } }));
  if (used) throw conflict('Packets or components are stored in this box. Move them first.');
  await prisma.storageBox.delete({ where: { id } });
  await audit(prisma, actorOf(req), 'box.delete', 'box', id);
  res.status(204).end();
});
