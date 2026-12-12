import type { PacketStatus, ProjectStatus, Role, TxnType } from './types';

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
/** Calendar dates arrive as UTC midnight, so they are formatted in UTC to keep the same day. */
const dayFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const formatDate = (v: string) => dateFmt.format(new Date(v));
export const formatDateTime = (v: string) => timeFmt.format(new Date(v));
export const formatDay = (v: string | null) => (v ? dayFmt.format(new Date(v)) : '–');
export const num = (n: number) => n.toLocaleString('en-IN');
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const inDays = (n: number) => localDay(new Date(Date.now() + n * 86_400_000));

export type Tone = 'neutral' | 'good' | 'info' | 'warn' | 'bad';
/** Label, tone, and whether the state is live: live states get a pulsing light. */
export type StatusValue = readonly [label: string, tone: Tone, live?: boolean];
export const packetStatus: Record<PacketStatus, StatusValue> = {
  AVAILABLE: ['Available', 'good'], ISSUED: ['Issued', 'info', true], PARTIALLY_ISSUED: ['Partially issued', 'info', true],
  PARTIALLY_CONSUMED: ['Partially consumed', 'neutral'], CONSUMED: ['Used up', 'neutral'], RETURNED: ['Returned', 'good'],
  DAMAGED: ['Damaged', 'bad'], LOST: ['Lost', 'bad'],
};
export const projectStatus: Record<ProjectStatus, StatusValue> = {
  PROPOSED: ['Proposed', 'neutral'], APPROVED: ['Approved', 'info'], IN_PROGRESS: ['In progress', 'info', true],
  TESTING: ['Testing', 'warn', true], COMPLETED: ['Completed', 'good'], ON_HOLD: ['On hold', 'neutral'],
};
export const txnType: Record<TxnType, [string, Tone]> = {
  PACKET_CREATED: ['Added', 'good'], ISSUE: ['Issued', 'info'], RETURN: ['Returned', 'good'], CONSUME: ['Consumed', 'neutral'],
  DAMAGE: ['Damaged', 'bad'], LOSS: ['Lost', 'bad'], ADJUSTMENT: ['Adjusted', 'warn'], VOID: ['Packet deleted', 'neutral'],
};
export const roleName: Record<Role, string> = { SUPER_ADMIN: 'Super Admin', LAB_COORDINATOR: 'Lab Coordinator', STUDENT: 'Student' };
export const issueStatus = (i: { outstandingQty: number; overdue?: boolean; status: string }): StatusValue =>
  i.outstandingQty === 0 ? ['Closed', 'good'] : i.overdue ? ['Overdue', 'bad', true] : i.status === 'PARTIALLY_RETURNED' ? ['Partly returned', 'warn'] : ['Outstanding', 'info', true];

export const yearName = (y: number | string) => ['', '1st', '2nd', '3rd', '4th'][Number(y)] + ' year';
