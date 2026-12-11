import { PrismaClient } from '@prisma/client';
import { seedMorningBriefFixtures } from '../src/lib/morningBriefFixtures';

async function main() {
  const prisma = new PrismaClient();
  try {
    await seedMorningBriefFixtures(prisma);
    console.log('Seeded Morning Brief synthetic fixtures into disposable local DB.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Failed to seed Morning Brief fixtures:', err);
  process.exit(1);
});
