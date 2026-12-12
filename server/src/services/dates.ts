import { env } from '../env.js';
import { addDays } from '../lib/util.js';

/** The instant a calendar day starts in the lab's timezone. */
export function startOfLabDay(day: string): Date {
  const utc = new Date(`${day}T00:00:00Z`);
  const shown = new Date(utc.toLocaleString('en-US', { timeZone: env.LAB_TIMEZONE, hour12: false }).replace(', 24:', ', 00:') + ' UTC');
  return new Date(utc.getTime() - (shown.getTime() - utc.getTime()));
}

/** Prisma filter covering whole lab days, inclusive at both ends. */
export function dayRange(from?: string, to?: string) {
  if (!from && !to) return undefined;
  return { ...(from && { gte: startOfLabDay(from) }), ...(to && { lt: startOfLabDay(addDays(to, 1)) }) };
}
