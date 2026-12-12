import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTPayload } from 'jose';
import { prisma } from '../db.js';
import { env } from '../env.js';
import type { User, UserRole } from '../generated/prisma/client.js';
import { forbidden, unauthorized } from '../lib/errors.js';

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

const issuer = `${env.SUPABASE_URL}/auth/v1`;
const options = { issuer, audience: 'authenticated' };
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

async function verify(token: string): Promise<JWTPayload> {
  if (env.SUPABASE_JWT_SECRET) {
    const key = new TextEncoder().encode(env.SUPABASE_JWT_SECRET);
    return (await jwtVerify(token, key, { ...options, algorithms: ['HS256'] })).payload;
  }
  return (await jwtVerify(token, jwks, { ...options, algorithms: ['ES256', 'RS256'] })).payload;
}

/** Verifies the Supabase token, then loads role and status from our own database. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw unauthorized();
  let payload: JWTPayload;
  try {
    payload = await verify(token);
  } catch (e) {
    // A JWKS outage is our problem, not a reason to sign the user out.
    if (e instanceof joseErrors.JWKSTimeout || !(e instanceof joseErrors.JOSEError)) throw e;
    throw unauthorized('Your session has expired. Please sign in again.');
  }
  const user = payload.sub ? await prisma.user.findUnique({ where: { id: payload.sub } }) : null;
  if (!user) throw forbidden('This account has not been given access to 5.0 Lab');
  if (!user.isActive) throw forbidden('This account has been deactivated');
  req.user = user;
  next();
}

const allow = (test: (u: User) => boolean) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) throw unauthorized();
  if (!test(req.user)) throw forbidden();
  next();
};
export const requireRole = (...roles: UserRole[]) => allow((u) => roles.includes(u.role));
export const requireAdmin = requireRole('SUPER_ADMIN');
export const requireStaff = requireRole('SUPER_ADMIN', 'LAB_COORDINATOR');
/** Adding or editing catalogue items and packets: admins, and coordinators who were permitted. */
export const requireInventoryEditor = allow((u) => u.role === 'SUPER_ADMIN' || (u.role === 'LAB_COORDINATOR' && u.canAddInventory));
