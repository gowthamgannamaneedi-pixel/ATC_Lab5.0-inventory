import { prisma } from '../db.js';
import { env } from '../env.js';
import { labToday, txnCode } from '../lib/util.js';

export async function dashboard() {
  const tz = env.LAB_TIMEZONE;
  const [cats, stock, issuedEver, projects, low, recent, byComponent, usage, monthly, byProject, overdue, pendingAdjustments] = await Promise.all([
    prisma.componentCategory.count(),
    prisma.packet.aggregate({
      where: { voidedAt: null }, _count: true,
      _sum: { totalQty: true, availableQty: true, issuedQty: true, consumedQty: true, damagedQty: true, lostQty: true },
    }),
    prisma.componentIssue.aggregate({ _sum: { quantity: true } }),
    prisma.project.groupBy({ by: ['status'], _count: true }),
    prisma.$queryRaw<{ id: string; name: string; unit: string; availableQty: number; minStock: number; total: number }[]>`
      SELECT c.id, c.name, c.unit, s.available_qty AS "availableQty", c.min_stock AS "minStock", COUNT(*) OVER ()::int AS total
      FROM components c JOIN component_stock s ON s.component_id = c.id
      WHERE c.is_active AND s.available_qty < c.min_stock
      ORDER BY s.available_qty::float / c.min_stock, c.name LIMIT 6`,
    prisma.inventoryTransaction.findMany({
      take: 8, orderBy: { seq: 'desc' },
      include: {
        packet: { select: { id: true, code: true } }, component: { select: { name: true, unit: true } },
        student: { select: { name: true } }, performedBy: { select: { fullName: true } },
      },
    }),
    prisma.$queryRaw`
      SELECT c.id, c.name, s.available_qty AS available, s.issued_qty AS issued, s.available_qty < c.min_stock AS low
      FROM components c JOIN component_stock s ON s.component_id = c.id
      WHERE s.available_qty + s.issued_qty > 0 ORDER BY s.issued_qty DESC, s.available_qty DESC, c.name LIMIT 8`,
    prisma.$queryRaw`
      SELECT c.name, SUM(i.quantity)::int AS issued FROM component_issues i JOIN components c ON c.id = i.component_id
      GROUP BY c.id ORDER BY issued DESC, c.name LIMIT 8`,
    prisma.$queryRaw`
      SELECT to_char(m, 'YYYY-MM') AS month, COALESCE(SUM(i.quantity), 0)::int AS issued
      FROM generate_series(date_trunc('month', now() AT TIME ZONE ${tz}) - interval '11 months', date_trunc('month', now() AT TIME ZONE ${tz}), interval '1 month') m
      LEFT JOIN component_issues i ON date_trunc('month', i.issued_at AT TIME ZONE ${tz}) = m
      GROUP BY m ORDER BY m`,
    prisma.$queryRaw`
      SELECT p.name, SUM(i.consumed_qty)::int AS consumed FROM component_issues i JOIN projects p ON p.id = i.project_id
      GROUP BY p.id HAVING SUM(i.consumed_qty) > 0 ORDER BY consumed DESC, p.name LIMIT 8`,
    prisma.componentIssue.count({ where: { outstandingQty: { gt: 0 }, dueDate: { lt: new Date(labToday()) } } }),
    prisma.inventoryAdjustment.count({ where: { status: 'PENDING' } }),
  ]);
  const count = (...s: string[]) => projects.filter((p) => s.includes(p.status)).reduce((n, p) => n + p._count, 0);
  const sum = stock._sum;
  return {
    figures: {
      categories: cats, packets: stock._count, totalComponents: sum.totalQty ?? 0, available: sum.availableQty ?? 0,
      issuedEver: issuedEver._sum.quantity ?? 0, withStudents: sum.issuedQty ?? 0, consumed: sum.consumedQty ?? 0,
      damaged: sum.damagedQty ?? 0, lost: sum.lostQty ?? 0, activeProjects: count('APPROVED', 'IN_PROGRESS', 'TESTING'),
      completedProjects: count('COMPLETED'), lowStock: low[0]?.total ?? 0, overdue, pendingAdjustments,
    },
    lowStock: low.map(({ total: _, ...l }) => l),
    recent: recent.map((t) => ({ ...t, code: txnCode(t.seq) })),
    charts: { byComponent, usage, monthly, byProject },
  };
}
