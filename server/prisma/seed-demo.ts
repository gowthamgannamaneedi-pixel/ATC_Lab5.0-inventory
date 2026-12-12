/**
 * Sample records for trying the app on your own machine. Every quantity goes through
 * the real inventory service, so the ledger is genuine. Refuses to run anywhere else.
 * Logins: the three accounts below, all with DEMO_PASSWORD.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../src/db.js';
import { env } from '../src/env.js';
import { supabaseAdmin } from '../src/lib/supabase.js';
import { addDays, labToday } from '../src/lib/util.js';
import { createPackets, issueComponents, recordReturn, writeOff } from '../src/services/inventory.js';

const local = (url: string) => ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
if (env.NODE_ENV === 'production' || !local(env.SUPABASE_URL) || !local(env.DATABASE_URL)) throw new Error('Demo data is for local development only');
if (await prisma.packet.count()) throw new Error('This database already has packets. Demo data is only added to an empty one.');

const DEMO_PASSWORD = 'local-demo-only-5.0';
async function login(email: string, fullName: string, role: 'SUPER_ADMIN' | 'LAB_COORDINATOR' | 'STUDENT') {
  const { data } = await supabaseAdmin.auth.admin.listUsers();
  let id = data.users.find((u) => u.email === email)?.id;
  if (!id) {
    const made = await supabaseAdmin.auth.admin.createUser({ email, password: DEMO_PASSWORD, email_confirm: true });
    if (made.error) throw made.error;
    id = made.data.user.id;
  }
  return prisma.user.upsert({ where: { id }, create: { id, email, fullName, role, canAddInventory: role === 'LAB_COORDINATOR' }, update: {} });
}
const admin = await login('admin@lab.test', 'Demo Admin', 'SUPER_ADMIN');
const coord = await login('coordinator@lab.test', 'Demo Coordinator', 'LAB_COORDINATOR');
const studentUser = await login('student@lab.test', 'Rahul Varma', 'STUDENT');

const names = ['Microcontrollers', 'Sensors', 'Motors and actuators', 'Communication modules', 'Displays', 'Power modules', 'Wires and connectors', 'Robotics components', 'Miscellaneous electronics'];
await prisma.componentCategory.createMany({ data: names.map((name) => ({ name })), skipDuplicates: true });
const cats = new Map((await prisma.componentCategory.findMany()).map((c) => [c.name, c.id]));
const box = async (code: string, name: string, location: string) => (await prisma.storageBox.create({ data: { code, name, location } })).id;
const boxes = [await box('A1', 'Boards', 'Rack A, shelf 1'), await box('A2', 'Sensors', 'Rack A, shelf 2'), await box('B1', 'Motors and power', 'Rack B, shelf 1'), await box('C1', 'Wires', 'Rack C, drawer 1')];

const packets: Record<string, string[]> = {};
for (const [code, name, cat, per, count, min, b, unit] of [
  ['ESP32', 'ESP32 Development Board', 'Microcontrollers', 5, 4, 10, 0, 'units'],
  ['UNO', 'Arduino Uno R3', 'Microcontrollers', 5, 3, 5, 0, 'units'],
  ['SOIL', 'Soil Moisture Sensor', 'Sensors', 10, 2, 8, 1, 'units'],
  ['HCSR04', 'Ultrasonic Sensor HC-SR04', 'Sensors', 5, 3, 10, 1, 'units'],
  ['DHT22', 'DHT22 Temperature Sensor', 'Sensors', 4, 2, 6, 1, 'units'],
  ['SG90', 'SG90 Servo Motor', 'Motors and actuators', 4, 4, 6, 2, 'units'],
  ['L298N', 'L298N Motor Driver', 'Robotics components', 2, 4, 4, 2, 'units'],
  ['OLED', '0.96 inch OLED Display', 'Displays', 3, 2, 5, 0, 'units'],
  ['LORA', 'LoRa SX1278 Module', 'Communication modules', 2, 2, 4, 0, 'units'],
  ['JUMPER', 'Jumper Wires, 40 strip', 'Wires and connectors', 10, 3, 10, 3, 'strips'],
] as const) {
  const c = await prisma.component.create({ data: { code, name, categoryId: cats.get(cat)!, defaultPacketQty: per, minStock: min, storageBoxId: boxes[b]!, unit } });
  packets[code] = (await createPackets({ componentId: c.id, count, quantity: per, storageBoxId: null, notes: null }, { id: admin.id })).map((p) => p.id);
}

const student = (niatId: string, name: string, department: string, year: number, userId?: string) =>
  prisma.student.create({ data: { niatId, name, department, year, userId, email: userId ? 'student@lab.test' : `${niatId.toLowerCase()}@student.test` } });
const rahul = await student('N24H01A0101', 'Rahul Varma', 'Computer Science', 2, studentUser.id);
const meena = await student('N24H01A0102', 'Meena Iyer', 'Computer Science', 2);
const arjun = await student('N23H01A0417', 'Arjun Das', 'Electronics', 3);
const sana = await student('N23H01A0422', 'Sana Sheikh', 'Electronics', 3);

let n = 0;
const project = (name: string, mentorName: string, status: 'IN_PROGRESS' | 'TESTING' | 'PROPOSED', description: string, ids: string[]) =>
  prisma.project.create({
    data: {
      seq: ++n, code: `PRJ-${String(n).padStart(4, '0')}`, name, mentorName, status, description, createdById: coord.id, startDate: new Date(addDays(labToday(), -30)),
      expectedEndDate: new Date(addDays(labToday(), 45)), members: { create: ids.map((studentId, i) => ({ studentId, isLead: i === 0 })) },
    },
  });
const irrigation = await project('Smart Irrigation System', 'Dr. Lakshmi Rao', 'IN_PROGRESS', 'Waters beds from soil moisture readings and tank level.', [rahul.id, meena.id]);
const rover = await project('Line Following Rover', 'Prof. Karthik S', 'TESTING', 'Four-wheel rover with obstacle avoidance.', [arjun.id, sana.id]);
await project('Campus Air Quality Map', 'Dr. Lakshmi Rao', 'PROPOSED', 'LoRa nodes reporting from each block.', [sana.id]);
await prisma.$executeRaw`SELECT setval(pg_get_serial_sequence('projects', 'seq'), ${n})`;

const actor = { id: coord.id };
const give = (code: string, i: number, studentId: string, projectId: string, quantity: number, due: number) =>
  issueComponents({ clientRequestId: randomUUID(), packetId: packets[code]![i]!, studentId, projectId, quantity, dueDate: new Date(addDays(labToday(), due)), notes: null }, actor);
const back = (issueId: string, q: Partial<Record<'returnedQty' | 'consumedQty' | 'damagedQty' | 'lostQty', number>>, notes: string | null = null) =>
  recordReturn({ clientRequestId: randomUUID(), issueId, returnedQty: 0, consumedQty: 0, damagedQty: 0, lostQty: 0, notes, ...q }, actor);

const esp = await give('ESP32', 0, rahul.id, irrigation.id, 3, 14);
await give('SOIL', 0, rahul.id, irrigation.id, 4, 14);
await give('HCSR04', 0, meena.id, irrigation.id, 1, 2);
const wires = await give('JUMPER', 0, meena.id, irrigation.id, 6, 14);
await give('SG90', 0, arjun.id, rover.id, 4, 7);
const l298 = await give('L298N', 0, arjun.id, rover.id, 2, 7);
const sonar = await give('HCSR04', 1, sana.id, rover.id, 5, 7);
await give('LORA', 0, arjun.id, rover.id, 1, 0);
const uno = await give('UNO', 0, sana.id, rover.id, 2, 21);
await back(esp.id, { returnedQty: 1 });
await back(wires.id, { consumedQty: 4, returnedQty: 1 });
await back(l298.id, { damagedQty: 1 }, 'Output stage burnt during motor stall test');
await back(sonar.id, { returnedQty: 2, lostQty: 1 }, 'One missing after field test');
await back(uno.id, { returnedQty: 2 });
await writeOff(packets.DHT22![0]!, 'CONSUME', 2, 'Used in the lab weather station', 1, actor);
console.log('Demo data ready. Sign-in details are in server/prisma/seed-demo.ts.');
await prisma.$disconnect();
