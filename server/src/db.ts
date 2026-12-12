import { PrismaPg } from '@prisma/adapter-pg';
import { env } from './env.js';
import { PrismaClient, type Prisma } from './generated/prisma/client.js';

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: 10 }),
  transactionOptions: { maxWait: 10_000, timeout: 20_000 },
});
export type Tx = Prisma.TransactionClient;
