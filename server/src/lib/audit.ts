import type { Request } from 'express';
import { prisma, type Tx } from '../db.js';
import type { Prisma } from '../generated/prisma/client.js';

export interface Actor {
  id: string;
  ip?: string;
}
export const actorOf = (req: Request): Actor => ({ id: req.user!.id, ip: req.ip });

export function audit(tx: Tx | typeof prisma, actor: Actor, action: string, entityType: string, entityId: string, details?: unknown) {
  return tx.auditLog.create({
    data: {
      userId: actor.id, ip: actor.ip ?? null, action, entityType, entityId,
      details: details === undefined ? undefined : (JSON.parse(JSON.stringify(details)) as Prisma.InputJsonValue),
    },
  });
}
