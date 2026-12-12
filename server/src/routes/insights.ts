import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors.js';
import { dateString, labToday } from '../lib/util.js';
import { requireStaff } from '../middleware/auth.js';
import { dashboard } from '../services/dashboard.js';
import { reports, runReport, toCsv, toPdf, toXlsx } from '../services/reports.js';

export const insights = Router();
insights.use(['/dashboard', '/reports'], requireStaff);

insights.get('/dashboard', async (_req, res) => res.json(await dashboard()));

insights.get('/reports', (_req, res) => {
  res.json(Object.entries(reports).map(([key, r]) => ({ key, title: r.title, dates: r.dates })));
});

insights.get('/reports/:key', async (req, res) => {
  const key = req.params.key!;
  const report = Object.hasOwn(reports, key) ? reports[key] : undefined;
  if (!report) throw notFound('Report');
  const q = z.object({
    from: dateString.optional(), to: dateString.optional(), search: z.string().trim().max(100).default(''),
    format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
  }).parse(req.query);
  const rows = await runReport(report, q);
  if (q.format === 'json') {
    // The screen shows the first 500 rows; exports always contain everything.
    res.json({ title: report.title, dates: report.dates, columns: report.columns, total: rows.length, rows: rows.slice(0, 500) });
    return;
  }
  res.attachment(`5.0-lab-${key}-${labToday()}.${q.format}`);
  if (q.format === 'csv') res.type('text/csv; charset=utf-8').send(toCsv(report, rows));
  else if (q.format === 'xlsx') res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await toXlsx(report, rows));
  else {
    const period = report.dates === 'asOf' ? `As of ${q.to ?? labToday()}` : q.from || q.to ? `${q.from ?? 'Start'} to ${q.to ?? labToday()}` : 'All dates';
    res.type('application/pdf');
    toPdf(report, rows, q.search ? `${period}  |  Search: ${q.search}` : period).pipe(res);
  }
});
