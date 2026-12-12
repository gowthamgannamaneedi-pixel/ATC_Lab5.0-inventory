import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import type { UserRole } from '../src/generated/prisma/client.js';

export const app = createApp();
export const uuid = randomUUID;
const secret = new TextEncoder().encode('test-secret-that-is-at-least-32-bytes-long');

export const token = (sub: string, over: { iss?: string; exp?: string; key?: Uint8Array } = {}) =>
  new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setAudience('authenticated')
    .setIssuer(over.iss ?? 'http://auth.test/auth/v1').setIssuedAt().setExpirationTime(over.exp ?? '1h').sign(over.key ?? secret);

export async function login(role: UserRole, extra: { canAddInventory?: boolean } = {}) {
  // The database allows one Super Admin, and the test files share a database.
  const id = role === 'SUPER_ADMIN' ? '00000000-0000-4000-8000-000000000001' : uuid();
  await prisma.user.createMany({ skipDuplicates: true, data: { id, email: `${id}@lab.test`, fullName: `${role} ${id.slice(0, 4)}`, role, ...extra } });
  const auth = `Bearer ${await token(id)}`;
  const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object) => {
    const r = request(app)[method](`/api${path}`).set('Authorization', auth);
    return body ? r.send(body) : r;
  };
  return { id, get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), del: call('delete') };
}
export type Client = Awaited<ReturnType<typeof login>>;

let n = Math.floor(Math.random() * 1e9); // Test files share one database.
export async function makeComponent(admin: Client, over: object = {}) {
  const cat = await prisma.componentCategory.upsert({ where: { name: 'Sensors' }, create: { name: 'Sensors' }, update: {} });
  const r = await admin.post('/components', { code: `CMP${++n}`, name: `Component ${n}`, categoryId: cat.id, unit: 'units', defaultPacketQty: 5, minStock: 0, ...over });
  if (r.status !== 201) throw new Error(r.text);
  return r.body as { id: string; code: string; updatedAt: string };
}
export async function makePacket(admin: Client, quantity = 5, over: object = {}) {
  const component = await makeComponent(admin, over);
  const r = await admin.post('/packets', { componentId: component.id, count: 1, quantity });
  if (r.status !== 201) throw new Error(r.text);
  return { component, packetId: r.body[0].id as string };
}
export async function makeStudent(admin: Client, name = 'Rahul') {
  const r = await admin.post('/students', { niatId: `NIAT${++n}`, name, email: `s${n}@college.test`, department: 'CSE', year: 2 });
  if (r.status !== 201) throw new Error(r.text);
  return r.body as { id: string; niatId: string; email: string };
}
export async function makeProject(staff: Client, studentIds: string[], status = 'IN_PROGRESS') {
  const r = await staff.post('/projects', { name: 'Smart Irrigation System', startDate: '2026-01-01', status, members: studentIds.map((studentId) => ({ studentId })) });
  if (r.status !== 201) throw new Error(r.text);
  return r.body as { id: string; code: string; updatedAt: string };
}
export const issue = (c: Client, packetId: string, studentId: string, projectId: string, quantity: number, over: object = {}) =>
  c.post('/issues', { clientRequestId: uuid(), packetId, studentId, projectId, quantity, ...over });
export const giveBack = (c: Client, issueId: string, q: object, over: object = {}) => c.post('/returns', { clientRequestId: uuid(), issueId, ...q, ...over });
