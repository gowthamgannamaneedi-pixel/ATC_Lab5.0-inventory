import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { Prisma } from '../generated/prisma/client.js';
import { addDays, issueCode, labToday, txnCode } from '../lib/util.js';
import { startOfLabDay } from './dates.js';
import { LOGO } from './labels.js';

type Cell = string | number | null;
export type Row = Record<string, Cell>;
interface Column { key: string; label: string; type?: 'number' | 'date'; width?: number }
interface Filters { from?: string; to?: string }
interface Report {
  title: string;
  /** asOf: stock position at the end of the "to" day, rebuilt from the ledger. range: events between two dates. */
  dates: 'asOf' | 'range';
  columns: Column[];
  rows: (f: Filters) => Promise<Row[]>;
}

const num = (key: string, label: string): Column => ({ key, label, type: 'number', width: 0.8 });
const txt = (key: string, label: string, width = 1.5): Column => ({ key, label, width });
const day = (key: string, label: string): Column => ({ key, label, type: 'date', width: 1 });

const between = (col: Prisma.Sql, f: Filters) => Prisma.sql`(
  ${f.from ? Prisma.sql`${col} >= ${startOfLabDay(f.from)}` : Prisma.sql`TRUE`} AND
  ${f.to ? Prisma.sql`${col} < ${startOfLabDay(addDays(f.to, 1))}` : Prisma.sql`TRUE`})`;
const localDay = (col: Prisma.Sql) => Prisma.sql`to_char(${col} AT TIME ZONE ${env.LAB_TIMEZONE}, 'YYYY-MM-DD')`;
const query = (sql: Prisma.Sql) => prisma.$queryRaw<Row[]>(sql);

const issueTotals = Prisma.sql`SUM(i.quantity)::int AS issued, SUM(i.returned_qty)::int AS returned, SUM(i.consumed_qty)::int AS consumed,
  SUM(i.damaged_qty)::int AS damaged, SUM(i.lost_qty)::int AS lost, SUM(i.outstanding_qty)::int AS outstanding,
  ${localDay(Prisma.sql`MAX(i.issued_at)`)} AS last_issued`;
const issueColumns = [
  num('issued', 'Issued'), num('returned', 'Returned'), num('consumed', 'Consumed'), num('damaged', 'Damaged'), num('lost', 'Lost'),
  num('outstanding', 'Outstanding'), day('last_issued', 'Last issued'),
];
const issueJoins = Prisma.sql`FROM component_issues i JOIN components c ON c.id = i.component_id JOIN packets k ON k.id = i.packet_id
  JOIN students s ON s.id = i.student_id JOIN projects p ON p.id = i.project_id`;

export const reports: Record<string, Report> = {
  inventory: {
    title: 'Complete inventory', dates: 'asOf',
    columns: [txt('code', 'Component ID', 1.2), txt('name', 'Component', 2.2), txt('category', 'Category'), num('packets', 'Packets'), num('total', 'Total'),
      num('available', 'Available'), num('issued', 'With students'), num('consumed', 'Consumed'), num('damaged', 'Damaged'), num('lost', 'Lost'), num('min_stock', 'Minimum')],
    rows: (f) => query(Prisma.sql`
      SELECT c.code, c.name, g.name AS category, COUNT(DISTINCT t.packet_id) FILTER (WHERE t.type = 'PACKET_CREATED')::int
          - COUNT(*) FILTER (WHERE t.type = 'VOID')::int AS packets,
        COALESCE(SUM(t.delta_total), 0)::int AS total, COALESCE(SUM(t.delta_available), 0)::int AS available, COALESCE(SUM(t.delta_issued), 0)::int AS issued,
        COALESCE(SUM(t.delta_consumed), 0)::int AS consumed, COALESCE(SUM(t.delta_damaged), 0)::int AS damaged, COALESCE(SUM(t.delta_lost), 0)::int AS lost,
        c.min_stock
      FROM components c JOIN component_categories g ON g.id = c.category_id
      LEFT JOIN inventory_transactions t ON t.component_id = c.id AND ${between(Prisma.sql`t.created_at`, { to: f.to })}
      GROUP BY c.id, g.name ORDER BY g.name, c.name`),
  },
  available: {
    title: 'Available stock', dates: 'asOf',
    columns: [txt('packet', 'Packet ID', 1.5), txt('component', 'Component', 2.2), txt('category', 'Category'), txt('box', 'Box', 0.8), txt('location', 'Location'), num('available', 'Available'), txt('unit', 'Unit', 0.6)],
    rows: (f) => query(Prisma.sql`
      SELECT k.code AS packet, c.name AS component, g.name AS category, b.code AS box, b.location, SUM(t.delta_available)::int AS available, c.unit
      FROM inventory_transactions t JOIN packets k ON k.id = t.packet_id JOIN components c ON c.id = k.component_id
      JOIN component_categories g ON g.id = c.category_id LEFT JOIN storage_boxes b ON b.id = k.storage_box_id
      WHERE ${between(Prisma.sql`t.created_at`, { to: f.to })}
      GROUP BY k.id, c.id, g.id, b.id HAVING SUM(t.delta_available) > 0 ORDER BY c.name, k.code`),
  },
  issued: {
    title: 'Issued components', dates: 'range',
    columns: [txt('code', 'Issue ID', 1.1), day('issued_on', 'Issued on'), txt('student', 'Student'), txt('niat_id', 'NIAT ID', 1.1), txt('project', 'Project'), txt('component', 'Component', 1.8),
      txt('packet', 'Packet ID', 1.5), num('quantity', 'Issued'), num('outstanding', 'Outstanding'), txt('issued_by', 'Issued by', 1.2)],
    rows: async (f) => (await query(Prisma.sql`
      SELECT i.seq, ${localDay(Prisma.sql`i.issued_at`)} AS issued_on, s.name AS student, s.niat_id, p.name AS project, c.name AS component,
        k.code AS packet, i.quantity, i.outstanding_qty AS outstanding, u.full_name AS issued_by
      ${issueJoins} JOIN users u ON u.id = i.issued_by_id WHERE ${between(Prisma.sql`i.issued_at`, f)} ORDER BY i.seq DESC`))
      .map(({ seq, ...r }) => ({ code: issueCode(seq as number), ...r })),
  },
  students: {
    title: 'Student-wise components', dates: 'range',
    columns: [txt('niat_id', 'NIAT ID', 1.1), txt('student', 'Student'), txt('component', 'Component', 1.8), ...issueColumns],
    rows: (f) => query(Prisma.sql`SELECT s.niat_id, s.name AS student, c.name AS component, ${issueTotals} ${issueJoins}
      WHERE ${between(Prisma.sql`i.issued_at`, f)} GROUP BY s.id, c.id ORDER BY s.name, c.name`),
  },
  projects: {
    title: 'Project-wise components', dates: 'range',
    columns: [txt('code', 'Project ID', 1), txt('project', 'Project', 1.8), txt('component', 'Component', 1.8), ...issueColumns],
    rows: (f) => query(Prisma.sql`SELECT p.code, p.name AS project, c.name AS component, ${issueTotals} ${issueJoins}
      WHERE ${between(Prisma.sql`i.issued_at`, f)} GROUP BY p.id, c.id ORDER BY p.name, c.name`),
  },
  losses: {
    title: 'Damaged and missing components', dates: 'range',
    columns: [txt('code', 'Transaction', 1.1), day('date', 'Date'), txt('type', 'Type', 0.8), txt('component', 'Component', 1.8), txt('packet', 'Packet ID', 1.5), num('quantity', 'Quantity'),
      txt('student', 'Student'), txt('project', 'Project'), txt('reason', 'Reason', 1.8)],
    rows: async (f) => (await query(Prisma.sql`
      SELECT t.seq, ${localDay(Prisma.sql`t.created_at`)} AS date, CASE t.type WHEN 'DAMAGE' THEN 'Damaged' ELSE 'Missing' END AS type,
        c.name AS component, k.code AS packet, t.quantity, s.name AS student, p.name AS project, t.reason
      FROM inventory_transactions t JOIN components c ON c.id = t.component_id JOIN packets k ON k.id = t.packet_id
      LEFT JOIN students s ON s.id = t.student_id LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.type IN ('DAMAGE', 'LOSS') AND ${between(Prisma.sql`t.created_at`, f)} ORDER BY t.seq DESC`))
      .map(({ seq, ...r }) => ({ code: txnCode(seq as number), ...r })),
  },
  consumption: {
    title: 'Component consumption', dates: 'range',
    columns: [txt('component', 'Component', 2), txt('category', 'Category'), txt('project', 'Project', 2), num('consumed', 'Consumed'), txt('unit', 'Unit', 0.6)],
    rows: (f) => query(Prisma.sql`
      SELECT c.name AS component, g.name AS category, COALESCE(p.name, 'Lab use') AS project, SUM(t.quantity)::int AS consumed, c.unit
      FROM inventory_transactions t JOIN components c ON c.id = t.component_id JOIN component_categories g ON g.id = c.category_id
      LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.type = 'CONSUME' AND ${between(Prisma.sql`t.created_at`, f)} GROUP BY c.id, g.id, p.id ORDER BY consumed DESC, c.name`),
  },
  movement: {
    title: 'Monthly inventory movement', dates: 'range',
    columns: [txt('month', 'Month', 0.8), txt('component', 'Component', 2), num('added', 'Added'), num('issued', 'Issued'), num('returned', 'Returned'), num('consumed', 'Consumed'),
      num('damaged', 'Damaged'), num('lost', 'Lost'), num('adjusted', 'Adjusted'), num('net', 'Net change in lab')],
    rows: (f) => query(Prisma.sql`
      SELECT to_char(t.created_at AT TIME ZONE ${env.LAB_TIMEZONE}, 'YYYY-MM') AS month, c.name AS component,
        COALESCE(SUM(t.delta_total) FILTER (WHERE t.type IN ('PACKET_CREATED', 'VOID')), 0)::int AS added,
        COALESCE(SUM(t.quantity) FILTER (WHERE t.type = 'ISSUE'), 0)::int AS issued,
        COALESCE(SUM(t.quantity) FILTER (WHERE t.type = 'RETURN'), 0)::int AS returned,
        COALESCE(SUM(t.quantity) FILTER (WHERE t.type = 'CONSUME'), 0)::int AS consumed,
        COALESCE(SUM(t.quantity) FILTER (WHERE t.type = 'DAMAGE'), 0)::int AS damaged,
        COALESCE(SUM(t.quantity) FILTER (WHERE t.type = 'LOSS'), 0)::int AS lost,
        COALESCE(SUM(t.delta_available) FILTER (WHERE t.type = 'ADJUSTMENT'), 0)::int AS adjusted,
        SUM(t.delta_available)::int AS net
      FROM inventory_transactions t JOIN components c ON c.id = t.component_id
      WHERE ${between(Prisma.sql`t.created_at`, f)} GROUP BY 1, c.id ORDER BY 1 DESC, c.name`),
  },
  pending: {
    title: 'Pending returns', dates: 'range',
    columns: [txt('code', 'Issue ID', 1.1), txt('student', 'Student'), txt('niat_id', 'NIAT ID', 1.1), txt('phone', 'Contact', 1.1), txt('project', 'Project'), txt('component', 'Component', 1.8), txt('packet', 'Packet ID', 1.5),
      num('outstanding', 'Outstanding'), day('issued_on', 'Issued on'), day('due', 'Due'), num('days_overdue', 'Days overdue')],
    rows: async (f) => (await query(Prisma.sql`
      SELECT i.seq, s.name AS student, s.niat_id, s.phone, p.name AS project, c.name AS component, k.code AS packet, i.outstanding_qty AS outstanding,
        ${localDay(Prisma.sql`i.issued_at`)} AS issued_on, to_char(i.due_date, 'YYYY-MM-DD') AS due,
        GREATEST(${labToday()}::date - i.due_date, 0)::int AS days_overdue
      ${issueJoins} WHERE i.outstanding_qty > 0 AND ${between(Prisma.sql`i.issued_at`, f)} ORDER BY i.due_date NULLS LAST, i.seq`))
      .map(({ seq, ...r }) => ({ code: issueCode(seq as number), ...r })),
  },
};

export async function runReport(report: Report, f: Filters & { search: string }) {
  const rows = await report.rows(f);
  const needle = f.search.toLowerCase();
  return needle ? rows.filter((r) => Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(needle))) : rows;
}

/** Spreadsheets run cells that start with these characters as formulas. */
const safe = (v: Cell) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(report: Report, rows: Row[]) {
  const cell = (v: Cell) => {
    const s = String(safe(v) ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [report.columns.map((c) => cell(c.label)), ...rows.map((r) => report.columns.map((c) => cell(r[c.key] ?? null)))];
  return '﻿' + lines.map((l) => l.join(',')).join('\r\n') + '\r\n';
}

export async function toXlsx(report: Report, rows: Row[]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(report.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = report.columns.map((c) => ({ header: c.label, key: c.key, width: c.type === 'number' ? 13 : Math.round((c.width ?? 1.5) * 14) }));
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: report.columns.length } };
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function toPdf(report: Report, rows: Row[], subtitle: string) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32, bufferPages: true, info: { Title: report.title } });
  const left = 32;
  const usable = doc.page.width - 64;
  const weight = report.columns.reduce((n, c) => n + (c.width ?? 1.5), 0);
  const cols = report.columns.map((c) => ({ ...c, w: ((c.width ?? 1.5) / weight) * usable }));
  doc.image(LOGO, left, 24, { width: 38 });
  doc.font('Helvetica-Bold').fontSize(14).text(report.title, left + 48, 28);
  doc.font('Helvetica').fontSize(8).fillColor('#555').text(`5.0 Lab, NIAT x CDU  |  ${subtitle}  |  ${rows.length} rows`);
  let y = 72;

  const line = (get: (c: Column) => Cell, bold: boolean) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(7).fillColor('#111');
    const cells = cols.map((c) => String(get(c) ?? ''));
    const h = Math.min(Math.max(...cells.map((t, i) => doc.heightOfString(t, { width: cols[i]!.w - 6 }))), 40) + 6;
    let x = left;
    cells.forEach((t, i) => {
      doc.text(t, x + 3, y + 3, { width: cols[i]!.w - 6, height: h - 5, ellipsis: true, align: cols[i]!.type === 'number' ? 'right' : 'left' });
      x += cols[i]!.w;
    });
    doc.moveTo(left, y + h).lineTo(left + usable, y + h).lineWidth(bold ? 0.8 : 0.3).strokeColor(bold ? '#333' : '#ccc').stroke();
    y += h;
  };
  line((c) => c.label, true);
  for (const r of rows) {
    if (y > doc.page.height - 62) {
      doc.addPage();
      y = 32;
      line((c) => c.label, true);
    }
    line((c) => r[c.key] ?? null, false);
  }
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#777').text(`Page ${i + 1} of ${count}`, left, doc.page.height - 24, { width: usable, align: 'right' });
  }
  doc.end();
  return doc;
}
