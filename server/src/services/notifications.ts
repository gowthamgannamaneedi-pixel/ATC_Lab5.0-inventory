import { prisma, type Tx } from '../db.js';
import type { NotificationType } from '../generated/prisma/client.js';
import { addDays, labToday } from '../lib/util.js';

interface Alert {
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  dedupeKey?: string;
}

export async function notify(tx: Tx | typeof prisma, userIds: (string | null | undefined)[], alert: Alert) {
  const ids = [...new Set(userIds.filter((id): id is string => !!id))];
  if (ids.length) await tx.notification.createMany({ data: ids.map((userId) => ({ userId, ...alert })), skipDuplicates: true });
}

export async function staffIds(tx: Tx | typeof prisma) {
  const staff = await tx.user.findMany({ where: { isActive: true, role: { in: ['SUPER_ADMIN', 'LAB_COORDINATOR'] } }, select: { id: true } });
  return staff.map((s) => s.id);
}

export async function availableFor(tx: Tx | typeof prisma, componentId: string) {
  const r = await tx.packet.aggregate({ where: { componentId, voidedAt: null }, _sum: { availableQty: true } });
  return r._sum.availableQty ?? 0;
}

/** Alerts staff at the moment stock crosses the minimum, not on every later movement. */
export async function alertIfStockFell(tx: Tx, componentId: string, before: number) {
  const c = await tx.component.findUniqueOrThrow({ where: { id: componentId } });
  const after = await availableFor(tx, componentId);
  if (c.minStock > 0 && after < c.minStock && before >= c.minStock) {
    await notify(tx, await staffIds(tx), {
      type: 'LOW_STOCK', title: `Low stock: ${c.name}`,
      body: `${after} ${c.unit} left in the lab. The minimum is ${c.minStock}.`, link: `/components/${c.id}`,
    });
  }
}

let lastScan = 0;
/** Raises overdue and due-soon alerts. Each is sent once per issue. */
export async function scanDueDates(force = false) {
  if (!force && Date.now() - lastScan < 30 * 60_000) return;
  lastScan = Date.now();
  const today = labToday();
  const issues = await prisma.componentIssue.findMany({
    where: { outstandingQty: { gt: 0 }, dueDate: { not: null, lte: new Date(addDays(today, 2)) } },
    include: { component: true, student: true, packet: true },
  });
  if (!issues.length) return;
  const staff = await staffIds(prisma);
  for (const i of issues) {
    const due = i.dueDate!.toISOString().slice(0, 10);
    const what = `${i.outstandingQty} × ${i.component.name} (${i.packet.code})`;
    if (due < today) {
      const alert = { type: 'OVERDUE_RETURN' as const, dedupeKey: `overdue:${i.id}:${due}` };
      await notify(prisma, staff, { ...alert, title: `Overdue: ${i.student.name}`, body: `${what} was due back on ${due}.`, link: `/returns?student=${i.studentId}` });
      await notify(prisma, [i.student.userId], { ...alert, title: 'Return overdue', body: `${what} was due back on ${due}.`, link: '/' });
    } else {
      await notify(prisma, [i.student.userId], {
        type: 'PENDING_RETURN', title: 'Return due soon', body: `${what} is due back on ${due}.`, link: '/', dedupeKey: `due:${i.id}:${due}`,
      });
    }
  }
}
