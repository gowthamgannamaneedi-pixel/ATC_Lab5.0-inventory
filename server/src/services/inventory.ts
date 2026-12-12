/**
 * Every stock movement in the system goes through this file.
 *
 * Pattern: open a transaction → lock the packet row → validate → insert a ledger
 * row. The database trigger applies the ledger row to the packet's counters, so
 * a quantity cannot change without a matching permanent record.
 */
import { randomBytes } from 'node:crypto';
import { prisma, type Tx } from '../db.js';
import type { AdjustmentKind, Prisma, TransactionType } from '../generated/prisma/client.js';
import { audit, type Actor } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { issueCode } from '../lib/util.js';
import { alertIfStockFell, availableFor, notify, staffIds } from './notifications.js';

export const ISSUABLE_PROJECT_STATUSES = ['APPROVED', 'IN_PROGRESS', 'TESTING'] as const;

async function lockPacket(tx: Tx, packetId: string) {
  await tx.$queryRaw`SELECT id FROM packets WHERE id = ${packetId}::uuid FOR UPDATE`;
  const packet = await tx.packet.findUnique({ where: { id: packetId }, include: { component: true } });
  if (!packet) throw notFound('Packet');
  if (packet.voidedAt) throw conflict(`${packet.code} has been removed from the register`);
  return packet;
}
type LockedPacket = Awaited<ReturnType<typeof lockPacket>>;

/** Rejects a change made from a screen that is out of date, e.g. after being offline. */
function assertVersion(packet: LockedPacket, expected: number) {
  if (packet.version !== expected)
    throw conflict(`${packet.code} changed since you opened it. Check the latest quantities and try again.`, 'STALE');
}

/** A repeated key means a retry. If the details were edited in between, say so instead of pretending the edit was saved. */
function sameRequest<T extends object>(saved: T, input: object, keys: (keyof T & string)[]): T {
  if (keys.some((k) => saved[k] !== (input as T)[k]))
    throw conflict('Your first attempt was already recorded with different details. Check the history before trying again.', 'ALREADY_RECORDED');
  return saved;
}

function record(
  tx: Tx, packet: { id: string; componentId: string }, actor: Actor, type: TransactionType, quantity: number,
  rest: Omit<Prisma.InventoryTransactionUncheckedCreateInput, 'type' | 'quantity' | 'packetId' | 'componentId' | 'performedById'>,
) {
  return tx.inventoryTransaction.create({
    data: { type, quantity, packetId: packet.id, componentId: packet.componentId, performedById: actor.id, ...rest },
  });
}

async function alertWriteOff(tx: Tx, packet: LockedPacket, type: 'DAMAGED' | 'MISSING', qty: number, extra = '') {
  await notify(tx, await staffIds(tx), {
    type, title: `${type === 'DAMAGED' ? 'Damaged' : 'Missing'}: ${packet.component.name}`,
    body: `${qty} ${packet.component.unit} from ${packet.code}.${extra}`, link: `/packets/${packet.id}`,
  });
}

// --- Registering packets ---------------------------------------------------
export function createPackets(
  input: { componentId: string; count: number; quantity: number; storageBoxId: string | null; notes: string | null }, actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    const component = await tx.component.findUnique({ where: { id: input.componentId } });
    if (!component) throw notFound('Component');
    if (!component.isActive) throw conflict('This component is archived');
    // The atomic increment hands each request its own block of packet numbers.
    const { packetSeq } = await tx.component.update({ where: { id: component.id }, data: { packetSeq: { increment: input.count } } });
    const first = packetSeq - input.count + 1;
    const packets = await tx.packet.createManyAndReturn({
      data: Array.from({ length: input.count }, (_, i) => ({
        code: `PKT-${component.code}-${String(first + i).padStart(3, '0')}`,
        qrToken: randomBytes(16).toString('base64url'),
        componentId: component.id,
        storageBoxId: input.storageBoxId ?? component.storageBoxId,
        initialQty: input.quantity,
        notes: input.notes,
      })),
    });
    await tx.inventoryTransaction.createMany({
      data: packets.map((p) => ({
        type: 'PACKET_CREATED' as const, quantity: input.quantity, deltaTotal: input.quantity, deltaAvailable: input.quantity,
        packetId: p.id, componentId: component.id, performedById: actor.id,
      })),
    });
    await audit(tx, actor, 'packet.create', 'component', component.id, { codes: packets.map((p) => p.code), quantity: input.quantity });
    return packets.map((p) => ({ id: p.id, code: p.code })).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  });
}

/** Removes a packet registered by mistake. Only possible before it has any movement. */
export function voidPacket(packetId: string, reason: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, packetId);
    const moved = await tx.inventoryTransaction.count({ where: { packetId, type: { not: 'PACKET_CREATED' } } });
    if (moved) throw conflict(`${packet.code} has transaction history and cannot be deleted`, 'HAS_HISTORY');
    const before = await availableFor(tx, packet.componentId);
    await record(tx, packet, actor, 'VOID', packet.availableQty, {
      deltaTotal: -packet.availableQty, deltaAvailable: -packet.availableQty, reason,
    });
    await tx.packet.update({ where: { id: packetId }, data: { voidedAt: new Date() } });
    await tx.inventoryAdjustment.updateMany({
      where: { packetId, status: 'PENDING' }, data: { status: 'REJECTED', reviewedById: actor.id, reviewedAt: new Date(), reviewNote: 'Packet deleted' },
    });
    await audit(tx, actor, 'packet.delete', 'packet', packetId, { code: packet.code, reason });
    await alertIfStockFell(tx, packet.componentId, before);
  });
}

// --- Issuing ---------------------------------------------------------------
export interface IssueInput {
  clientRequestId: string;
  packetId: string;
  studentId: string;
  projectId: string;
  quantity: number;
  dueDate: Date | null;
  notes: string | null;
}

export async function issueComponents(input: IssueInput, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, input.packetId);
    // Checked after taking the lock, so a double-tap waits here and then finds the first request's result.
    const repeat = await tx.componentIssue.findUnique({ where: { clientRequestId: input.clientRequestId } });
    if (repeat) return sameRequest(repeat, input, ['packetId', 'studentId', 'projectId', 'quantity']);

    const student = await tx.student.findUnique({ where: { id: input.studentId } });
    if (!student) throw notFound('Student');
    if (!student.isActive) throw conflict(`${student.name} is marked inactive`);
    const project = await tx.project.findUnique({
      where: { id: input.projectId }, include: { members: { where: { studentId: student.id, leftAt: null } } },
    });
    if (!project) throw notFound('Project');
    if (!(ISSUABLE_PROJECT_STATUSES as readonly string[]).includes(project.status))
      throw conflict(`${project.name} is ${project.status.toLowerCase().replace('_', ' ')}. Components can only be issued to approved or running projects.`);
    if (!project.members.length) throw conflict(`${student.name} is not a member of ${project.name}`);
    if (input.quantity > packet.availableQty)
      throw conflict(`Only ${packet.availableQty} ${packet.component.unit} available in ${packet.code}`, 'INSUFFICIENT_STOCK');

    const before = await availableFor(tx, packet.componentId);
    const issue = await tx.componentIssue.create({
      data: { ...input, componentId: packet.componentId, issuedById: actor.id, outstandingQty: input.quantity },
    });
    await record(tx, packet, actor, 'ISSUE', input.quantity, {
      deltaAvailable: -input.quantity, deltaIssued: input.quantity,
      issueId: issue.id, studentId: student.id, projectId: project.id, reason: input.notes,
    });
    await audit(tx, actor, 'issue.create', 'issue', issue.id, {
      code: issueCode(issue.seq), packet: packet.code, student: student.niatId, quantity: input.quantity,
    });

    const what = `${input.quantity} × ${packet.component.name} (${packet.code})`;
    await notify(tx, [student.userId], { type: 'ISSUED', title: 'Components issued to you', body: `${what} for ${project.name}.`, link: '/' });
    await notify(tx, (await staffIds(tx)).filter((id) => id !== actor.id), {
      type: 'ISSUED', title: `Issued to ${student.name}`, body: `${what} for ${project.name}.`, link: `/packets/${packet.id}`,
    });
    await alertIfStockFell(tx, packet.componentId, before);
    return issue;
  });
}

// --- Returns: any mix of returned / consumed / damaged / lost --------------
export interface ReturnInput {
  clientRequestId: string;
  issueId: string;
  returnedQty: number;
  consumedQty: number;
  damagedQty: number;
  lostQty: number;
  notes: string | null;
}

export async function recordReturn(input: ReturnInput, actor: Actor) {
  const found = await prisma.componentIssue.findUnique({ where: { id: input.issueId }, select: { packetId: true } });
  if (!found) throw notFound('Issue record');
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, found.packetId);
    const repeat = await tx.componentReturn.findUnique({ where: { clientRequestId: input.clientRequestId } });
    if (repeat) return sameRequest(repeat, input, ['issueId', 'returnedQty', 'consumedQty', 'damagedQty', 'lostQty']);

    const issue = await tx.componentIssue.findUniqueOrThrow({ where: { id: input.issueId }, include: { student: true } });
    const { returnedQty, consumedQty, damagedQty, lostQty } = input;
    const sum = returnedQty + consumedQty + damagedQty + lostQty;
    if (sum <= 0) throw badRequest('Enter at least one quantity');
    if (sum > issue.outstandingQty)
      throw conflict(`Only ${issue.outstandingQty} ${packet.component.unit} outstanding on this issue`, 'EXCEEDS_OUTSTANDING');

    const ret = await tx.componentReturn.create({ data: { ...input, receivedById: actor.id } });
    const outstandingQty = issue.outstandingQty - sum;
    await tx.componentIssue.update({
      where: { id: issue.id },
      data: {
        returnedQty: { increment: returnedQty }, consumedQty: { increment: consumedQty },
        damagedQty: { increment: damagedQty }, lostQty: { increment: lostQty },
        outstandingQty, status: outstandingQty ? 'PARTIALLY_RETURNED' : 'CLOSED', closedAt: outstandingQty ? null : new Date(),
      },
    });

    const link = { issueId: issue.id, returnId: ret.id, studentId: issue.studentId, projectId: issue.projectId, reason: input.notes };
    if (returnedQty) await record(tx, packet, actor, 'RETURN', returnedQty, { ...link, deltaIssued: -returnedQty, deltaAvailable: returnedQty });
    if (consumedQty) await record(tx, packet, actor, 'CONSUME', consumedQty, { ...link, deltaIssued: -consumedQty, deltaConsumed: consumedQty });
    if (damagedQty) await record(tx, packet, actor, 'DAMAGE', damagedQty, { ...link, deltaIssued: -damagedQty, deltaDamaged: damagedQty });
    if (lostQty) await record(tx, packet, actor, 'LOSS', lostQty, { ...link, deltaIssued: -lostQty, deltaLost: lostQty });

    await audit(tx, actor, 'return.create', 'issue', issue.id, { code: issueCode(issue.seq), returnedQty, consumedQty, damagedQty, lostQty });
    const by = ` Reported on return by ${issue.student.name}.`;
    if (damagedQty) await alertWriteOff(tx, packet, 'DAMAGED', damagedQty, by);
    if (lostQty) await alertWriteOff(tx, packet, 'MISSING', lostQty, by);
    return ret;
  });
}

// --- Write-offs of stock that is in the lab --------------------------------
export function writeOff(
  packetId: string, type: 'DAMAGE' | 'LOSS' | 'CONSUME', quantity: number, reason: string, expectedVersion: number, actor: Actor,
) {
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, packetId);
    assertVersion(packet, expectedVersion);
    if (quantity > packet.availableQty)
      throw conflict(`Only ${packet.availableQty} ${packet.component.unit} are in the lab. Use Returns for components held by a student.`, 'INSUFFICIENT_STOCK');
    const before = await availableFor(tx, packet.componentId);
    const target = type === 'DAMAGE' ? { deltaDamaged: quantity } : type === 'LOSS' ? { deltaLost: quantity } : { deltaConsumed: quantity };
    await record(tx, packet, actor, type, quantity, { deltaAvailable: -quantity, ...target, reason });
    await audit(tx, actor, `packet.${type.toLowerCase()}`, 'packet', packetId, { code: packet.code, quantity, reason });
    if (type === 'DAMAGE') await alertWriteOff(tx, packet, 'DAMAGED', quantity);
    if (type === 'LOSS') await alertWriteOff(tx, packet, 'MISSING', quantity);
    await alertIfStockFell(tx, packet.componentId, before);
  });
}

// --- Adjustments: coordinators request, super admins approve ---------------
export interface AdjustmentInput {
  packetId: string;
  kind: AdjustmentKind;
  delta: number;
  reason: string;
  expectedVersion: number;
}

function checkAdjustment(packet: LockedPacket, kind: AdjustmentKind, delta: number) {
  if (delta === 0) throw badRequest('The quantity has not changed');
  if (kind !== 'CORRECTION' && delta < 0) throw badRequest('Quantity must be positive');
  if (kind === 'CORRECTION' && packet.availableQty + delta < 0) throw conflict('That would make the available quantity negative');
  if (kind === 'REPAIRED' && delta > packet.damagedQty) throw conflict(`Only ${packet.damagedQty} damaged in ${packet.code}`);
  if (kind === 'RECOVERED' && delta > packet.lostQty) throw conflict(`Only ${packet.lostQty} lost from ${packet.code}`);
}

async function applyAdjustment(tx: Tx, packet: LockedPacket, adj: { id: string; kind: AdjustmentKind; delta: number; reason: string }, actor: Actor) {
  checkAdjustment(packet, adj.kind, adj.delta);
  const before = await availableFor(tx, packet.componentId);
  const other = adj.kind === 'CORRECTION' ? { deltaTotal: adj.delta } : adj.kind === 'REPAIRED' ? { deltaDamaged: -adj.delta } : { deltaLost: -adj.delta };
  await record(tx, packet, actor, 'ADJUSTMENT', Math.abs(adj.delta), { deltaAvailable: adj.delta, ...other, adjustmentId: adj.id, reason: adj.reason });
  await alertIfStockFell(tx, packet.componentId, before);
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;

export function requestAdjustment(input: AdjustmentInput, actor: Actor, isAdmin: boolean) {
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, input.packetId);
    assertVersion(packet, input.expectedVersion);
    checkAdjustment(packet, input.kind, input.delta);
    const { expectedVersion: _, ...data } = input;
    const adj = await tx.inventoryAdjustment.create({
      data: { ...data, requestedById: actor.id, ...(isAdmin && { status: 'APPROVED' as const, reviewedById: actor.id, reviewedAt: new Date() }) },
    });
    if (isAdmin) await applyAdjustment(tx, packet, adj, actor);
    else {
      const admins = await tx.user.findMany({ where: { role: 'SUPER_ADMIN', isActive: true }, select: { id: true } });
      await notify(tx, admins.map((a) => a.id), {
        type: 'ADJUSTMENT', title: 'Adjustment needs approval',
        body: `${packet.code}: ${signed(input.delta)} ${packet.component.unit}. ${input.reason}`, link: '/adjustments',
      });
    }
    await audit(tx, actor, isAdmin ? 'adjustment.apply' : 'adjustment.request', 'packet', packet.id, {
      code: packet.code, kind: input.kind, delta: input.delta, reason: input.reason,
    });
    return adj;
  });
}

export async function reviewAdjustment(id: string, approve: boolean, note: string | null, actor: Actor) {
  const found = await prisma.inventoryAdjustment.findUnique({ where: { id }, select: { packetId: true } });
  if (!found) throw notFound('Adjustment');
  return prisma.$transaction(async (tx) => {
    const packet = await lockPacket(tx, found.packetId);
    const adj = await tx.inventoryAdjustment.findUniqueOrThrow({ where: { id } });
    if (adj.status !== 'PENDING') throw conflict('This adjustment has already been reviewed');
    if (approve) await applyAdjustment(tx, packet, adj, actor);
    const updated = await tx.inventoryAdjustment.update({
      where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: actor.id, reviewNote: note, reviewedAt: new Date() },
    });
    await audit(tx, actor, approve ? 'adjustment.approve' : 'adjustment.reject', 'packet', packet.id, { code: packet.code, delta: adj.delta, note });
    await notify(tx, [adj.requestedById], {
      type: 'ADJUSTMENT', title: `Adjustment ${approve ? 'approved' : 'rejected'}`,
      body: `${packet.code}: ${signed(adj.delta)}.${note ? ' ' + note : ''}`, link: `/packets/${packet.id}`,
    });
    return updated;
  });
}
