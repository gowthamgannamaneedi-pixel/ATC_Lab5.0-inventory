export type Role = 'SUPER_ADMIN' | 'LAB_COORDINATOR' | 'STUDENT';
export type PacketStatus = 'AVAILABLE' | 'ISSUED' | 'PARTIALLY_ISSUED' | 'PARTIALLY_CONSUMED' | 'CONSUMED' | 'RETURNED' | 'DAMAGED' | 'LOST';
export type ProjectStatus = 'PROPOSED' | 'APPROVED' | 'IN_PROGRESS' | 'TESTING' | 'COMPLETED' | 'ON_HOLD';
export type TxnType = 'PACKET_CREATED' | 'ISSUE' | 'RETURN' | 'CONSUME' | 'DAMAGE' | 'LOSS' | 'ADJUSTMENT' | 'VOID';

export interface Page<T> { items: T[]; total: number }
export interface Me { id: string; email: string; fullName: string; role: Role; canAddInventory: boolean }
export interface Category { id: string; name: string; description: string | null; _count: { components: number } }
export interface Box { id: string; code: string; name: string; location: string; description: string | null; packetCount: number; availableQty: number }

interface Quantities { totalQty: number; availableQty: number; issuedQty: number; consumedQty: number; damagedQty: number; lostQty: number; returnedQty: number }
export interface Component extends Quantities {
  id: string; code: string; name: string; description: string | null; unit: string; categoryId: string; categoryName: string;
  imageId: string | null; defaultPacketQty: number; minStock: number; storageBoxId: string | null; boxCode: string | null;
  boxName: string | null; boxLocation: string | null; isActive: boolean; createdAt: string; updatedAt: string; packetCount: number;
}
interface PacketBase extends Quantities {
  id: string; code: string; componentId: string; initialQty: number; status: PacketStatus; version: number; notes: string | null;
  createdAt: string; voidedAt: string | null; storageBoxId: string | null; storageBox: Omit<Box, 'packetCount' | 'availableQty'> | null;
}
export interface PacketRow extends PacketBase { component: { id: string; name: string; unit: string; imageId: string | null } }

export interface StudentRef { id: string; name: string; niatId: string }
export interface ProjectRef { id: string; code: string; name: string }
export interface Student extends StudentRef {
  email: string | null; phone: string | null; department: string | null; year: number; isActive: boolean; holding: number; createdAt: string;
}
export interface Issue {
  id: string; code: string; quantity: number; returnedQty: number; consumedQty: number; damagedQty: number; lostQty: number; outstandingQty: number;
  status: 'OUTSTANDING' | 'PARTIALLY_RETURNED' | 'CLOSED'; issuedAt: string; dueDate: string | null; closedAt: string | null; overdue: boolean; notes: string | null;
  packet: { id: string; code: string }; component: { id: string; code: string; name: string; unit: string };
  student: StudentRef; project: ProjectRef; issuedBy: { fullName: string };
  returns: { id: string; returnedAt: string; returnedQty: number; consumedQty: number; damagedQty: number; lostQty: number; notes: string | null; receivedBy: { fullName: string } }[];
}
export interface PacketDetail extends PacketBase {
  component: { id: string; code: string; name: string; unit: string; imageId: string | null; category: { name: string } };
  issues: (Omit<Issue, 'packet' | 'component' | 'code' | 'overdue' | 'returns'> & { returns: { returnedAt: string }[] })[];
  adjustments: { id: string; kind: string; delta: number; reason: string; requestedBy: { fullName: string } }[];
  qrUrl: string;
}
export interface Project {
  id: string; code: string; name: string; description: string | null; mentorName: string | null; startDate: string; expectedEndDate: string | null;
  completedAt: string | null; status: ProjectStatus; updatedAt: string; createdAt: string; holding: number;
  members: { student: StudentRef & { department?: string; year?: number }; studentId: string; isLead: boolean; leftAt: string | null }[];
}
export interface ProjectDetail extends Project {
  issues: Issue[]; images: { id: string; fileId: string }[]; createdBy: { fullName: string };
  updates: { id: string; body: string; createdAt: string; author: { fullName: string } }[];
}
export interface StudentProfile extends Omit<Student, 'holding'> { hasLogin: boolean; issues: Issue[]; projects: (Project & { isLead: boolean })[] }
export interface Txn {
  id: string; code: string; type: TxnType; quantity: number; deltaAvailable: number; availableAfter: number; reason: string | null; createdAt: string;
  packet: { id: string; code: string }; component: { id: string; name: string; unit: string };
  student: StudentRef | null; project: ProjectRef | null; performedBy: { fullName: string };
}
export interface Adjustment {
  id: string; kind: 'CORRECTION' | 'REPAIRED' | 'RECOVERED'; delta: number; reason: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; createdAt: string;
  reviewNote: string | null; packet: { id: string; code: string; availableQty: number; component: { name: string; unit: string } };
  requestedBy: { fullName: string }; reviewedBy: { fullName: string } | null;
}
export interface Notification { id: string; type: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }
export interface User {
  id: string; email: string; fullName: string; role: Role; canAddInventory: boolean; isActive: boolean; createdAt: string; student: { id: string; niatId: string } | null;
}
