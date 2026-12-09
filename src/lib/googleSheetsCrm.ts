import { google } from 'googleapis';
import { PrismaClient } from '@prisma/client';
import { importCrmCsvToDb, type CrmImportSummary } from './crmCsvImport';

export interface GoogleSheetReadResult {
  spreadsheetId: string;
  tabName: string;
  headers: string[];
  dataRowCount: number;
  csvText: string;
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function readCrmGoogleSheet(params: {
  spreadsheetId: string;
  tabName: string;
  keyFilePath?: string;
}): Promise<GoogleSheetReadResult> {
  const keyFile = params.keyFilePath || process.env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH;
  if (!keyFile) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON_PATH is not set');
  }

  const auth = new google.auth.GoogleAuth({
    keyFile,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  });

  const sheets = google.sheets({ version: 'v4', auth });

  const meta = await sheets.spreadsheets.get({
    spreadsheetId: params.spreadsheetId,
    fields: 'sheets.properties.title',
  });

  const sheetTitles = (meta.data.sheets || [])
    .map((s) => s.properties?.title)
    .filter((t): t is string => Boolean(t));

  if (!sheetTitles.includes(params.tabName)) {
    throw new Error(
      `Tab "${params.tabName}" not found in spreadsheet. Available tabs: ${sheetTitles.join(', ')}`,
    );
  }

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: params.spreadsheetId,
    range: `${params.tabName}!A:L`,
    valueRenderOption: 'FORMATTED_VALUE',
  });

  const rows = res.data.values || [];
  if (rows.length === 0) {
    throw new Error(`Tab "${params.tabName}" is empty`);
  }

  const headers = rows[0].map((h) => String(h ?? '').trim());
  const colL = headers[11] ?? '';
  if (colL.toLowerCase() !== 'true utm content') {
    throw new Error(`Expected column L header to be "True UTM Content", got "${colL}"`);
  }

  const dataRows = rows.slice(1).filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
  const csvLines = [headers.map(escapeCsvCell).join(',')];
  for (const row of dataRows) {
    const padded = Array.from({ length: 12 }, (_, idx) => row[idx] ?? '');
    csvLines.push(padded.map(escapeCsvCell).join(','));
  }

  return {
    spreadsheetId: params.spreadsheetId,
    tabName: params.tabName,
    headers,
    dataRowCount: dataRows.length,
    csvText: csvLines.join('\n'),
  };
}

export async function dryRunCrmGoogleSheet(
  prisma: PrismaClient,
  params: {
    spreadsheetId: string;
    tabName: string;
    keyFilePath?: string;
  },
): Promise<{
  tabName: string;
  dataRowCount: number;
  columnLHeader: string;
  summary: CrmImportSummary;
}> {
  const sheet = await readCrmGoogleSheet(params);
  const summary = await importCrmCsvToDb(prisma, sheet.csvText, {
    mode: 'dry-run',
    markCoverageConfirmed: false,
  });
  return {
    tabName: sheet.tabName,
    dataRowCount: sheet.dataRowCount,
    columnLHeader: sheet.headers[11] ?? '',
    summary,
  };
}
