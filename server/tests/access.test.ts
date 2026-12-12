import ExcelJS from 'exceljs';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { startOfLabDay } from '../src/services/dates.js';
import { reports, toCsv } from '../src/services/reports.js';
import { app, giveBack, issue, login, makeComponent, makePacket, makeProject, makeStudent, token, type Client } from './helpers.js';

let admin: Client, coord: Client, trusted: Client, student: Client;
beforeAll(async () => {
  [admin, coord, trusted, student] = [await login('SUPER_ADMIN'), await login('LAB_COORDINATOR'), await login('LAB_COORDINATOR', { canAddInventory: true }), await login('STUDENT')];
});

describe('sign-in', () => {
  const me = (t: string) => request(app).get('/api/me').set('Authorization', `Bearer ${t}`);
  it('rejects missing, forged, expired and wrong-issuer tokens', async () => {
    expect((await request(app).get('/api/me')).status).toBe(401);
    expect((await me(await token(admin.id, { key: new Uint8Array(32) }))).status).toBe(401);
    expect((await me(await token(admin.id, { exp: '-1m' }))).status).toBe(401);
    expect((await me(await token(admin.id, { iss: 'http://evil.test/auth/v1' }))).status).toBe(401);
  });
  it('rejects logins that were never given access, and deactivated ones', async () => {
    expect((await me(await token(crypto.randomUUID()))).status).toBe(403);
    const u = await login('LAB_COORDINATOR');
    await admin.patch(`/users/${u.id}`, { isActive: false });
    expect((await u.get('/me')).status).toBe(403);
  });
});

describe('roles', () => {
  it('gives students their own data and nothing else', async () => {
    const mine = await makeStudent(admin, 'Me');
    await prisma.student.update({ where: { id: mine.id }, data: { userId: student.id } });
    expect((await student.get('/me/student')).body).toMatchObject({ id: mine.id, name: 'Me', issues: [], projects: [] });
    for (const path of ['/components', '/packets', '/packets/lookup?code=abc', '/students', `/students/${mine.id}`, '/projects', '/issues', '/transactions', '/adjustments', '/dashboard', '/reports', '/reports/inventory', '/users', '/audit-logs', '/boxes', '/categories'])
      expect([path, (await student.get(path)).status]).toEqual([path, 403]);
    for (const path of ['/issues', '/returns', '/packets', '/components', '/projects', '/students', '/users', '/files'])
      expect([path, (await student.post(path, {})).status]).toEqual([path, 403]);
  });
  it('lets only permitted coordinators add inventory', async () => {
    const c = await makeComponent(trusted);
    expect((await coord.post('/packets', { componentId: c.id, count: 1, quantity: 1 })).status).toBe(403);
    expect((await trusted.post('/packets', { componentId: c.id, count: 1, quantity: 1 })).status).toBe(201);
  });
  it('keeps user and student management with super admins', async () => {
    expect((await trusted.get('/users')).status).toBe(403);
    expect((await trusted.post('/students', {})).status).toBe(403);
    expect((await admin.patch(`/users/${admin.id}`, { isActive: false })).status).toBe(403);
  });
});

describe('one super admin', () => {
  it('cannot be joined by a second one through the API or the database', async () => {
    expect((await admin.post('/users', { role: 'SUPER_ADMIN', email: 'two@lab.test', fullName: 'Second Admin', password: 'long-enough-pw' })).status).toBe(400);
    expect((await admin.patch(`/users/${coord.id}`, { role: 'SUPER_ADMIN' })).status).toBe(400);
    await expect(prisma.user.update({ where: { id: coord.id }, data: { role: 'SUPER_ADMIN' } })).rejects.toThrow();
    expect(await prisma.user.count({ where: { role: 'SUPER_ADMIN' } })).toBe(1);
  });
});

describe('students and projects', () => {
  const upload = (csv: string, commit = false) => request(app).post(`/api/students/import?commit=${commit}`);
  it('previews a CSV, then imports only the valid rows', async () => {
    const csv = 'NIAT ID,Name,Email,Department,Year\nN900,Asha,asha@x.test,ECE,2\nN901,Bad,not-an-email,ECE,2\nN900,Dup,dup@x.test,ECE,2\n';
    const auth = `Bearer ${await token(admin.id)}`;
    const run = (commit: boolean) => upload(csv, commit).set('Authorization', auth).attach('file', Buffer.from(csv), 's.csv');
    expect((await run(false)).body).toMatchObject({ committed: false, valid: 1, skipped: 1, errors: [{ row: 3, niatId: 'N901' }] });
    expect(await prisma.student.count({ where: { niatId: 'N900' } })).toBe(0);
    expect((await run(true)).body.valid).toBe(1);
    expect((await run(true)).body).toMatchObject({ valid: 0, skipped: 2 });
  });
  it('needs only a name, NIAT ID and a year from 1 to 4', async () => {
    const csv = 'niat_id,name,year\nN910,First,1\nN911,Second,2\nN912,Fifth,5\n';
    const r = await upload(csv, true).set('Authorization', `Bearer ${await token(admin.id)}`).attach('file', Buffer.from(csv), 's.csv');
    expect(r.body).toMatchObject({ valid: 2, errors: [{ row: 4, message: 'Year must be 1 to 4' }] });
    const list = (await coord.get('/students?year=2&search=N91')).body;
    expect(list.items).toMatchObject([{ niatId: 'N911', email: null, department: null, year: 2 }]);
    expect((await admin.post('/users', { role: 'STUDENT', studentId: list.items[0].id, password: 'long-enough-1' })).status).toBe(400);
  });
  it('will not drop a member or deactivate a student who still holds components', async () => {
    const { packetId } = await makePacket(admin);
    const [a, b] = [await makeStudent(admin), await makeStudent(admin)];
    const p = await makeProject(coord, [a.id, b.id]);
    const i = await issue(coord, packetId, a.id, p.id, 1);
    const edit = async (ids: string[]) => {
      const cur = (await coord.get(`/projects/${p.id}`)).body;
      return coord.put(`/projects/${p.id}`, { ...cur, startDate: '2026-01-01', members: ids.map((studentId) => ({ studentId })) });
    };
    expect((await edit([b.id])).status).toBe(409);
    expect((await admin.put(`/students/${a.id}`, { ...a, name: 'A B', department: 'CSE', year: 2, isActive: false })).status).toBe(409);
    await giveBack(coord, i.body.id, { returnedQty: 1 });
    expect((await edit([b.id])).status).toBe(200);
    const after = (await coord.get(`/projects/${p.id}`)).body;
    expect(after.issues).toHaveLength(1);
    expect((await coord.patch(`/projects/${p.id}/status`, { status: 'COMPLETED' })).body.completedAt).toBeTruthy();
  });
});

describe('reports', () => {
  it('produces every report in every format', async () => {
    const { packetId } = await makePacket(admin, 5);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    const i = await issue(coord, packetId, s.id, p.id, 4);
    await giveBack(coord, i.body.id, { consumedQty: 1, damagedQty: 1 });
    for (const key of Object.keys(reports)) {
      const json = await coord.get(`/reports/${key}?from=2026-01-01&to=2099-01-01`);
      expect([key, json.status, json.body.rows.length > 0]).toEqual([key, 200, true]);
      const cols = json.body.columns.map((c: { key: string }) => c.key);
      for (const c of cols) expect(Object.keys(json.body.rows[0])).toContain(c);
      const pdf = await coord.get(`/reports/${key}?format=pdf`).buffer().parse((r, cb) => { const d: Buffer[] = []; r.on('data', (x) => d.push(x)); r.on('end', () => cb(null, Buffer.concat(d))); });
      expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
      const xlsx = await coord.get(`/reports/${key}?format=xlsx`).buffer().parse((r, cb) => { const d: Buffer[] = []; r.on('data', (x) => d.push(x)); r.on('end', () => cb(null, Buffer.concat(d))); });
      const book = new ExcelJS.Workbook();
      await book.xlsx.load(xlsx.body);
      expect(book.worksheets[0]!.rowCount).toBeGreaterThan(1);
      expect((await coord.get(`/reports/${key}?format=csv`)).text.split('\r\n').length).toBeGreaterThan(2);
    }
    expect((await coord.get('/reports/constructor')).status).toBe(404);
  });
  it('agrees with the live figures and rebuilds past stock from the ledger', async () => {
    const live = (await coord.get('/dashboard')).body.figures;
    const rows = (await coord.get('/reports/inventory')).body.rows as Record<string, number>[];
    const sum = (k: string) => rows.reduce((n, r) => n + r[k]!, 0);
    expect([sum('packets'), sum('total'), sum('available'), sum('issued'), sum('damaged')]).toEqual([live.packets, live.totalComponents, live.available, live.withStudents, live.damaged]);
    const past = (await coord.get('/reports/inventory?to=2020-01-01')).body.rows as Record<string, number>[];
    expect(past.every((r) => r.total === 0)).toBe(true);
  });
  it('neutralises spreadsheet formulas', () => {
    expect(toCsv(reports.available!, [{ packet: '=HYPERLINK("x")', available: 1 }])).toContain(`"'=HYPERLINK(""x"")"`);
  });
  it('uses the lab timezone for day boundaries', () => {
    expect(startOfLabDay('2026-03-10').toISOString()).toBe('2026-03-09T18:30:00.000Z');
  });
});
