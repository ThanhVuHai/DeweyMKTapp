import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { importCrmCsvToDb } from '../src/lib/crmCsvImport';

async function main() {
  const args = process.argv.slice(2);
  const isApply = args.includes('--apply');
  const isDryRun = args.includes('--dry-run') || !isApply;
  const fileArgIdx = args.findIndex((a) => a === '--file');
  const filePath =
    fileArgIdx >= 0 && args[fileArgIdx + 1]
      ? args[fileArgIdx + 1]
      : path.join(process.cwd(), 'data', 'crm_sample.csv');

  const csvText = fs.readFileSync(filePath, 'utf8');
  const prisma = new PrismaClient();
  try {
    const summary = await importCrmCsvToDb(prisma, csvText, {
      mode: isDryRun ? 'dry-run' : 'apply',
      markCoverageConfirmed: false,
    });
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('CRM CSV import failed:', err);
  process.exit(1);
});
