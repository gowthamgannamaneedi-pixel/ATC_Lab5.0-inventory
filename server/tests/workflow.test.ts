import { beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.js';
import { scanDueDates } from '../src/services/notifications.js';
import { addDays, labToday } from '../src/lib/util.js';
import { giveBack, issue, login, makeComponent, makePacket, makeProject, makeStudent, uuid, type Client } from './helpers.js';

let admin: Client;
let coord: Client;
beforeAll(async () => {
  admin = await login('SUPER_ADMIN');
  coord = await login('LAB_COORDINATOR');
});
const packet = async (id: string) => (await admin.get(`/packets/${id}`)).body;

describe('the full packet workflow', () => {
  it('component → packet → QR → scan → issue → return → stock → history', async () => {
    const component = await makeComponent(admin, { code: 'ESP32', name: 'ESP32 Development Board' });
    const made = await admin.post('/packets', { componentId: component.id, count: 2, quantity: 5 });
    expect(made.body.map((p: { code: string }) => p.code)).toEqual(['PKT-ESP32-001', 'PKT-ESP32-002']);
    const id = made.body[0].id;

    const { qrUrl } = await packet(id);
    expect(qrUrl).toMatch(/^http:\/\/localhost:5173\/p\/[\w-]{22}$/);
    const scanned = await coord.get(`/packets/lookup?code=${qrUrl.split('/p/')[1]}`);
    expect(scanned.body).toEqual({ id, code: 'PKT-ESP32-001' });
    expect((await coord.get('/packets/lookup?code=pkt-esp32-001')).body.id).toBe(id);

    const rahul = await makeStudent(admin);
    const project = await makeProject(coord, [rahul.id]);
    const issued = await issue(coord, id, rahul.id, project.id, 3);
    expect(issued.status).toBe(201);
    expect(issued.body.code).toMatch(/^ISS-\d{6}$/);
    expect(await packet(id)).toMatchObject({ availableQty: 2, issuedQty: 3, status: 'PARTIALLY_ISSUED' });

    // The example from the brief: 5 in the packet, 3 taken, 2 returned, 1 consumed.
    expect((await giveBack(coord, issued.body.id, { returnedQty: 2, consumedQty: 1 })).status).toBe(201);
    const after = await packet(id);
    // 2 never left the lab and 2 came back, so 4 are available.
    expect(after).toMatchObject({ totalQty: 5, availableQty: 4, issuedQty: 0, consumedQty: 1, returnedQty: 2, status: 'PARTIALLY_CONSUMED' });
    expect(after.issues[0]).toMatchObject({ outstandingQty: 0, status: 'CLOSED' });

    const stock = (await admin.get(`/components/${component.id}`)).body;
    expect(stock).toMatchObject({ packetCount: 2, totalQty: 10, availableQty: 9, consumedQty: 1, issuedQty: 0 });

    const history = (await admin.get(`/transactions?packetId=${id}`)).body.items;
    expect(history.map((t: { type: string }) => t.type)).toEqual(['CONSUME', 'RETURN', 'ISSUE', 'PACKET_CREATED']);
    expect(history.map((t: { availableAfter: number }) => t.availableAfter)).toEqual([4, 4, 2, 5]);

    const detail = (await coord.get(`/projects/${project.id}`)).body;
    expect(detail.issues[0]).toMatchObject({ quantity: 3, returnedQty: 2, consumedQty: 1, outstandingQty: 0 });
  });

  it('keeps several students on one packet separate', async () => {
    const { packetId } = await makePacket(admin, 10);
    const [a, b] = [await makeStudent(admin, 'Asha'), await makeStudent(admin, 'Bala')];
    const project = await makeProject(coord, [a.id, b.id]);
    const ia = await issue(coord, packetId, a.id, project.id, 4);
    await issue(coord, packetId, b.id, project.id, 6);
    expect(await packet(packetId)).toMatchObject({ availableQty: 0, issuedQty: 10, status: 'ISSUED' });
    await giveBack(coord, ia.body.id, { returnedQty: 1, damagedQty: 1, lostQty: 1 });
    expect(await packet(packetId)).toMatchObject({ availableQty: 1, issuedQty: 7, damagedQty: 1, lostQty: 1 });
    expect((await coord.get(`/students/${a.id}`)).body.issues[0].outstandingQty).toBe(1);
    expect((await coord.get(`/students/${b.id}`)).body.issues[0].outstandingQty).toBe(6);
    await giveBack(coord, ia.body.id, { returnedQty: 1 });
    expect((await coord.get(`/issues?packetId=${packetId}&open=true`)).body.total).toBe(1);
  });

  it('shows RETURNED once everything is back, and DAMAGED or LOST when nothing else is left', async () => {
    const { packetId } = await makePacket(admin, 2);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    const i = await issue(coord, packetId, s.id, p.id, 2);
    await giveBack(coord, i.body.id, { returnedQty: 2 });
    const back = await packet(packetId);
    expect(back.status).toBe('RETURNED');
    await coord.post(`/packets/${packetId}/write-off`, { type: 'DAMAGE', quantity: 2, reason: 'Short circuit', expectedVersion: back.version });
    expect((await packet(packetId)).status).toBe('DAMAGED');
    const other = await makePacket(admin, 1);
    await coord.post(`/packets/${other.packetId}/write-off`, { type: 'LOSS', quantity: 1, reason: 'Not in box', expectedVersion: 1 });
    expect((await packet(other.packetId)).status).toBe('LOST');
  });
});

describe('stock rules', () => {
  it('never issues more than is available, even under concurrent requests', async () => {
    const { packetId } = await makePacket(admin, 5);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    expect((await issue(coord, packetId, s.id, p.id, 6)).body.error.code).toBe('INSUFFICIENT_STOCK');
    const all = await Promise.all(Array.from({ length: 8 }, () => issue(coord, packetId, s.id, p.id, 1)));
    expect(all.filter((r) => r.status === 201)).toHaveLength(5);
    expect(all.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await packet(packetId)).toMatchObject({ availableQty: 0, issuedQty: 5 });
  });

  it('treats a retried request as the same issue or return', async () => {
    const { packetId } = await makePacket(admin, 5);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    const key = { clientRequestId: uuid() };
    const [a, b] = await Promise.all([issue(coord, packetId, s.id, p.id, 2, key), issue(coord, packetId, s.id, p.id, 2, key)]);
    expect(a.body.id).toBe(b.body.id);
    expect((await packet(packetId)).availableQty).toBe(3);
    const back = { clientRequestId: uuid() };
    await giveBack(coord, a.body.id, { returnedQty: 1 }, back);
    await giveBack(coord, a.body.id, { returnedQty: 1 }, back);
    expect((await packet(packetId)).availableQty).toBe(4);

    // Same key, different quantity: the edit must not look as if it was saved.
    const changed = await issue(coord, packetId, s.id, p.id, 3, key);
    expect([changed.status, changed.body.error.code]).toEqual([409, 'ALREADY_RECORDED']);
    expect((await packet(packetId)).availableQty).toBe(4);
  });

  it('never accepts back more than is outstanding', async () => {
    const { packetId } = await makePacket(admin, 5);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    const i = await issue(coord, packetId, s.id, p.id, 3);
    expect((await giveBack(coord, i.body.id, { returnedQty: 2, consumedQty: 2 })).body.error.code).toBe('EXCEEDS_OUTSTANDING');
    expect((await giveBack(coord, i.body.id, {})).status).toBe(400);
    expect((await giveBack(coord, i.body.id, { returnedQty: -1, consumedQty: 2 })).status).toBe(400);
    const both = await Promise.all([giveBack(coord, i.body.id, { returnedQty: 2 }), giveBack(coord, i.body.id, { returnedQty: 2 })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('only issues to active members of approved projects', async () => {
    const { packetId } = await makePacket(admin);
    const [s, stranger] = [await makeStudent(admin), await makeStudent(admin)];
    expect((await issue(coord, packetId, s.id, (await makeProject(coord, [s.id], 'ON_HOLD')).id, 1)).status).toBe(409);
    const p = await makeProject(coord, [s.id]);
    expect((await issue(coord, packetId, stranger.id, p.id, 1)).status).toBe(409);
    expect((await issue(coord, packetId, s.id, p.id, 1, { dueDate: '2020-01-01' })).status).toBe(400);
  });

  it('deletes only packets with no history', async () => {
    const a = await makePacket(admin);
    expect((await admin.del(`/packets/${a.packetId}`, { reason: 'Typed twice' })).status).toBe(204);
    expect((await admin.get(`/components/${a.component.id}`)).body).toMatchObject({ packetCount: 0, totalQty: 0 });
    expect((await admin.get(`/packets?componentId=${a.component.id}`)).body.total).toBe(0);
    const b = await makePacket(admin);
    await coord.post(`/packets/${b.packetId}/write-off`, { type: 'LOSS', quantity: 1, reason: 'missing', expectedVersion: 1 });
    expect((await admin.del(`/packets/${b.packetId}`, { reason: 'Typed twice' })).body.error.code).toBe('HAS_HISTORY');
  });

  it('rejects changes from an out-of-date screen', async () => {
    const { packetId, component } = await makePacket(admin);
    const loss = { type: 'LOSS', quantity: 1, reason: 'missing', expectedVersion: 1 };
    expect((await coord.post(`/packets/${packetId}/write-off`, loss)).status).toBe(201);
    expect((await coord.post(`/packets/${packetId}/write-off`, loss)).body.error.code).toBe('STALE');
    const full = (await admin.get(`/components/${component.id}`)).body;
    expect((await admin.put(`/components/${component.id}`, { ...full, name: 'Renamed' })).status).toBe(200);
    expect((await admin.put(`/components/${component.id}`, { ...full, name: 'Again' })).body.error.code).toBe('STALE');
  });

  it('needs a super admin to approve a coordinator adjustment', async () => {
    const { packetId } = await makePacket(admin, 5);
    const req = await coord.post(`/packets/${packetId}/adjustments`, { kind: 'CORRECTION', delta: 2, reason: 'Recounted', expectedVersion: 1 });
    expect(req.body.status).toBe('PENDING');
    expect((await packet(packetId)).availableQty).toBe(5);
    expect((await coord.post(`/adjustments/${req.body.id}/review`, { approve: true })).status).toBe(403);
    expect((await admin.post(`/adjustments/${req.body.id}/review`, { approve: true })).status).toBe(200);
    expect(await packet(packetId)).toMatchObject({ initialQty: 5, totalQty: 7, availableQty: 7 });
    expect((await admin.post(`/adjustments/${req.body.id}/review`, { approve: true })).status).toBe(409);
    const v = (await packet(packetId)).version;
    expect((await admin.post(`/packets/${packetId}/adjustments`, { kind: 'REPAIRED', delta: 1, reason: 'Fixed it', expectedVersion: v })).status).toBe(409);
  });
});

describe('the database itself', () => {
  it('refuses counter edits, ledger edits and unbalanced rows', async () => {
    const { packetId } = await makePacket(admin);
    await expect(prisma.packet.update({ where: { id: packetId }, data: { availableQty: 99 } })).rejects.toThrow(/inventory transaction/);
    await expect(prisma.packet.update({ where: { id: packetId }, data: { qrToken: 'x' } })).rejects.toThrow(/immutable/);
    await expect(prisma.packet.delete({ where: { id: packetId } })).rejects.toThrow();
    const t = await prisma.inventoryTransaction.findFirstOrThrow({ where: { packetId } });
    await expect(prisma.inventoryTransaction.update({ where: { id: t.id }, data: { quantity: 9 } })).rejects.toThrow(/append-only/);
    await expect(prisma.inventoryTransaction.delete({ where: { id: t.id } })).rejects.toThrow(/append-only/);
    const base = { packetId, componentId: t.componentId, performedById: admin.id, type: 'ISSUE' as const, quantity: 9 };
    await expect(prisma.inventoryTransaction.create({ data: { ...base, deltaAvailable: -9, deltaIssued: 9 } })).rejects.toThrow();
    await expect(prisma.inventoryTransaction.create({ data: { ...base, deltaAvailable: -1 } })).rejects.toThrow();
  });

  it('has counters that equal the ledger, and issues that equal what packets say is out', async () => {
    const bad = await prisma.$queryRaw<unknown[]>`
      SELECT p.code FROM packets p JOIN (
        SELECT packet_id, SUM(delta_total) t, SUM(delta_available) a, SUM(delta_issued) i, SUM(delta_consumed) c, SUM(delta_damaged) d, SUM(delta_lost) l
        FROM inventory_transactions GROUP BY packet_id) x ON x.packet_id = p.id
      LEFT JOIN (SELECT packet_id, SUM(outstanding_qty) o FROM component_issues GROUP BY packet_id) y ON y.packet_id = p.id
      WHERE (p.total_qty, p.available_qty, p.issued_qty, p.consumed_qty, p.damaged_qty, p.lost_qty) IS DISTINCT FROM (x.t, x.a, x.i, x.c, x.d, x.l)
        OR p.issued_qty <> COALESCE(y.o, 0)`;
    expect(bad).toEqual([]);
  });

  it('has row-level security on every table', async () => {
    const open = await prisma.$queryRaw<{ relname: string }[]>`
      SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT relrowsecurity AND relname <> '_prisma_migrations'`;
    expect(open).toEqual([]);
  });
});

describe('alerts', () => {
  it('raises low stock once when the minimum is crossed', async () => {
    const { packetId, component } = await makePacket(admin, 5, { minStock: 4 });
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    for (let i = 0; i < 3; i++) await issue(coord, packetId, s.id, p.id, 1);
    expect(await prisma.notification.count({ where: { userId: admin.id, type: 'LOW_STOCK', link: `/components/${component.id}` } })).toBe(1);
  });

  it('raises each overdue return once', async () => {
    const { packetId } = await makePacket(admin);
    const s = await makeStudent(admin);
    const p = await makeProject(coord, [s.id]);
    const i = await issue(coord, packetId, s.id, p.id, 1, { dueDate: labToday() });
    await prisma.componentIssue.update({ where: { id: i.body.id }, data: { dueDate: new Date(addDays(labToday(), -1)) } });
    await scanDueDates(true);
    await scanDueDates(true);
    expect(await prisma.notification.count({ where: { userId: admin.id, type: 'OVERDUE_RETURN' } })).toBe(1);
    expect((await coord.get('/issues?overdue=true')).body.total).toBe(1);
  });
});
