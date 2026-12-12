import { createApp } from './app.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { scanDueDates } from './services/notifications.js';

const server = createApp().listen(env.PORT, () => console.log(`API listening on port ${env.PORT}`));

const scan = () => scanDueDates(true).catch((e) => console.error('Due date scan failed', e));
void scan();
const timer = setInterval(scan, 60 * 60_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => void prisma.$disconnect().then(() => process.exit(0)));
  });
