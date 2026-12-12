/** Reference data every installation needs. Safe to run repeatedly. Contains no demo records. */
import { prisma } from '../src/db.js';

const categories = [
  'Microcontrollers', 'Sensors', 'Motors and actuators', 'Communication modules', 'Displays',
  'Power modules', 'Wires and connectors', 'Robotics components', 'Miscellaneous electronics',
];
await prisma.componentCategory.createMany({ data: categories.map((name) => ({ name })), skipDuplicates: true });
console.log(`${categories.length} component categories ready`);
await prisma.$disconnect();
