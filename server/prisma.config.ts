import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { databaseUrl } from './src/lib/database-url.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  // Migrations need a direct or session connection. Set DIRECT_URL only if DATABASE_URL is a transaction pooler.
  datasource: { url: databaseUrl(process.env.DIRECT_URL || process.env.DATABASE_URL || '', 'migrations') },
});
