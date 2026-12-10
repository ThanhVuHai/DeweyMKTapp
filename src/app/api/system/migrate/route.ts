import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifyAuth } from '@/lib/auth';
import { verifyDatabaseIsolation, assertDatabaseIsolation } from '@/lib/sync/preflightGuard';
import { Logger } from '@/lib/logger';
import { recordUserAction } from '@/lib/audit';
import {
  loadSystemCheckAccounts,
  snapshotAccountInsights,
  type AccountInsightsSnapshot,
} from '@/lib/system/accountTargets';

interface AccountIntegrity {
  id: string;
  accountId: string;
  accountName: string;
  pre: AccountInsightsSnapshot;
  post: AccountInsightsSnapshot;
  status: 'INTACT' | 'CHANGED';
}

function buildAccountIntegrity(
  accounts: Array<{ id: string; accountId: string; accountName: string }>,
  pre: Map<string, AccountInsightsSnapshot>,
  post: Map<string, AccountInsightsSnapshot>
): AccountIntegrity[] {
  return accounts.map(a => {
    const before = pre.get(a.id) ?? { insightsCount: 0, storedSpend: 0 };
    const after = post.get(a.id) ?? { insightsCount: 0, storedSpend: 0 };
    const intact = before.insightsCount === after.insightsCount && before.storedSpend === after.storedSpend;
    return {
      id: a.id,
      accountId: a.accountId,
      accountName: a.accountName,
      pre: before,
      post: after,
      status: intact ? 'INTACT' : 'CHANGED',
    };
  });
}

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    // 1. Strict Authentication Guard
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'Chưa đăng nhập. Vui lòng đăng nhập lại với quyền quản trị.' },
        { status: 401 }
      );
    }

    // 2. Strict Preview Environment Guard (Never allow on Production)
    const vercelEnv = process.env.VERCEL_ENV;
    if (vercelEnv === 'production') {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'PRODUCTION_MIGRATION_FORBIDDEN',
          message: 'Cấm thực thi: Endpoint migration chỉ được phép chạy trên Preview, tuyệt đối không được chạy trên Production.',
        },
        { status: 403 }
      );
    }

    // 3. Runtime Migration Disabled Guard
    if (process.env.DISABLE_RUNTIME_MIGRATION === 'true') {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'RUNTIME_MIGRATION_DISABLED',
          message: 'Runtime migration execution đã bị vô hiệu hóa.',
        },
        { status: 403 }
      );
    }

    // 4. Strict Database Isolation Preflight (Preview branch protection)
    const isolation = verifyDatabaseIsolation();
    if (isolation.status !== 'PASS') {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'DATABASE_ISOLATION_FAILED',
          message: `Không thể áp dụng migration: Trạng thái cách ly là ${isolation.status}. ${isolation.message}`,
          isolation,
        },
        { status: 403 }
      );
    }

    assertDatabaseIsolation();

    // 5. Pre-Migration Baseline Verification (DEW-105): every linked ACTIVE account,
    // or the accounts named by ?accountIds= / ?accountId=. One grouped aggregate.
    const target = await loadSystemCheckAccounts(new URL(request.url).searchParams);
    if (target.kind === 'not_found') {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'ACCOUNT_NOT_FOUND',
          message: `Không tìm thấy tài khoản quảng cáo: ${target.requested.join(', ') || '(trống)'}`,
        },
        { status: 404 }
      );
    }
    const baselineAccounts = target.accounts.map(a => ({ id: a.id, accountId: a.accountId, accountName: a.accountName }));
    const baselineIds = baselineAccounts.map(a => a.id);
    const preSnapshot = await snapshotAccountInsights(baselineIds);
    const preAuditLogCount = await prisma.auditLog.count();

    // Check if SyncLog and SyncCheckpoint tables already exist
    interface TableCheckRow {
      exists: boolean;
    }
    const tableCheck = await prisma.$queryRaw<TableCheckRow[]>`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'SyncLog'
      ) as exists;
    `;
    const syncLogAlreadyExists = tableCheck[0]?.exists || false;

    const checkpointTableCheck = await prisma.$queryRaw<TableCheckRow[]>`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'SyncCheckpoint'
      ) as exists;
    `;
    const syncCheckpointAlreadyExists = checkpointTableCheck[0]?.exists || false;

    // 6. Disable runtime execution if already migrated
    if (syncLogAlreadyExists && syncCheckpointAlreadyExists && process.env.ENABLE_RUNTIME_MIGRATION !== 'true') {
      const accounts = buildAccountIntegrity(baselineAccounts, preSnapshot, preSnapshot);
      return NextResponse.json({
        success: true,
        alreadyApplied: true,
        runtimeExecutionDisabled: true,
        message: 'Bảng SyncLog và SyncCheckpoint đã tồn tại và migration đã hoàn tất. Runtime migration execution đã được vô hiệu hóa để bảo đảm an toàn cơ sở dữ liệu.',
        postMigration: {
          syncLogExists: true,
          syncCheckpointExists: true,
          auditLogCount: preAuditLogCount,
        },
        accounts,
        accountsSummary: { total: accounts.length, intact: accounts.length, changed: 0, filtered: target.filtered, unresolved: target.unresolved },
        overallStatus: 'INTACT',
        dataIntegrityVerified: true,
      });
    }

    // 4. Execute Additive DDL Migration
    // Idempotent execution of Enums, SyncLog table, and performance indexes
    await prisma.$executeRawUnsafe(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LogLevel') THEN
          CREATE TYPE "LogLevel" AS ENUM ('INFO', 'WARN', 'ERROR', 'DEBUG', 'CRITICAL');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'LogModule') THEN
          CREATE TYPE "LogModule" AS ENUM ('SYSTEM', 'META_API', 'META_CONNECTION', 'SYNC_ENGINE', 'DATABASE', 'USER_ACTION');
        END IF;
      END$$;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "SyncLog" (
          "id" TEXT NOT NULL,
          "severity" "LogLevel" NOT NULL DEFAULT 'INFO',
          "module" "LogModule" NOT NULL DEFAULT 'SYSTEM',
          "eventType" TEXT NOT NULL,
          "message" TEXT NOT NULL,
          "actor" TEXT,
          "environment" TEXT,
          "commitSha" TEXT,
          "adAccountId" TEXT,
          "reportingDateFrom" TIMESTAMP(3),
          "reportingDateTo" TIMESTAMP(3),
          "syncJobId" TEXT,
          "correlationId" TEXT,
          "stage" TEXT,
          "durationMs" INTEGER,
          "recordCount" INTEGER,
          "retryAttempt" INTEGER,
          "httpStatus" INTEGER,
          "metaErrorCode" INTEGER,
          "metaErrorSubcode" INTEGER,
          "metaIsTransient" BOOLEAN,
          "metaFbtraceId" TEXT,
          "metaErrorMessage" TEXT,
          "sanitizedMeta" JSONB,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

          CONSTRAINT "SyncLog_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncLog_createdAt_idx" ON "SyncLog"("createdAt");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncLog_syncJobId_idx" ON "SyncLog"("syncJobId");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncLog_correlationId_idx" ON "SyncLog"("correlationId");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncLog_adAccountId_createdAt_idx" ON "SyncLog"("adAccountId", "createdAt");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncLog_severity_module_idx" ON "SyncLog"("severity", "module");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");`);

    // Additive Task 2.4: SyncCheckpoint Table & Indexes
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "SyncCheckpoint" (
          "id" TEXT NOT NULL,
          "adAccountId" TEXT NOT NULL,
          "syncJobId" TEXT NOT NULL,
          "reportingDate" TEXT NOT NULL,
          "status" TEXT NOT NULL DEFAULT 'PENDING',
          "attemptCount" INTEGER NOT NULL DEFAULT 0,
          "completedAt" TIMESTAMP(3),
          "recordCount" INTEGER NOT NULL DEFAULT 0,
          "spend" DOUBLE PRECISION NOT NULL DEFAULT 0,
          "impressions" INTEGER NOT NULL DEFAULT 0,
          "clicks" INTEGER NOT NULL DEFAULT 0,
          "isEmptyDay" BOOLEAN NOT NULL DEFAULT FALSE,
          "lastError" TEXT,
          "retryEligible" BOOLEAN NOT NULL DEFAULT TRUE,
          "nextEligibleAt" TIMESTAMP(3),
          "metadataJson" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

          CONSTRAINT "SyncCheckpoint_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "SyncCheckpoint_adAccountId_reportingDate_key" ON "SyncCheckpoint"("adAccountId", "reportingDate");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncCheckpoint_syncJobId_idx" ON "SyncCheckpoint"("syncJobId");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncCheckpoint_status_idx" ON "SyncCheckpoint"("status");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncCheckpoint_adAccountId_status_idx" ON "SyncCheckpoint"("adAccountId", "status");`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SyncCheckpoint_retryEligible_nextEligibleAt_idx" ON "SyncCheckpoint"("retryEligible", "nextEligibleAt");`);

    // 5. Post-Migration Verification
    const postTableCheck = await prisma.$queryRaw<TableCheckRow[]>`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'SyncLog'
      ) as exists;
    `;
    const syncLogExistsNow = postTableCheck[0]?.exists || false;

    const postCheckpointCheck = await prisma.$queryRaw<TableCheckRow[]>`
      SELECT EXISTS (
        SELECT FROM information_schema.tables 
        WHERE table_schema = 'public' 
        AND table_name = 'SyncCheckpoint'
      ) as exists;
    `;
    const syncCheckpointExistsNow = postCheckpointCheck[0]?.exists || false;

    // Verify indexes
    interface IndexRow {
      indexname: string;
    }
    const indexes = await prisma.$queryRaw<IndexRow[]>`
      SELECT indexname FROM pg_indexes 
      WHERE tablename = 'SyncLog' OR tablename = 'AuditLog' OR tablename = 'SyncCheckpoint';
    `;
    const indexNames = indexes.map(i => i.indexname);

    // Verify advertising records & spend remain unchanged, per account
    const postSnapshot = await snapshotAccountInsights(baselineIds);
    const accounts = buildAccountIntegrity(baselineAccounts, preSnapshot, postSnapshot);
    const changedCount = accounts.filter(a => a.status === 'CHANGED').length;
    const postAuditLogCount = await prisma.auditLog.count();

    const dataIntegrityPassed =
      syncCheckpointExistsNow &&
      changedCount === 0 &&
      postAuditLogCount >= preAuditLogCount;

    // Record User Action Audit
    await recordUserAction({
      userId: auth.user?.id || null,
      actorEmail: auth.user?.email || 'admin',
      action: 'APPLY_ADDITIVE_MIGRATION',
      entityType: 'DATABASE_SCHEMA',
      entityId: '20261127_add_synccheckpoint_additive',
      after: {
        syncLogAlreadyExists,
        syncCheckpointAlreadyExists,
        syncLogExistsNow,
        syncCheckpointExistsNow,
        indexesCreated: indexNames,
        dataIntegrityPassed,
        accounts: accounts.map(a => ({ accountId: a.accountId, status: a.status })),
      },
    });

    await Logger.info(
      'DATABASE',
      'AdditiveMigrationApplied',
      'Đã áp dụng thành công additive migration SyncLog và SyncCheckpoint trên Neon Preview.',
      {},
      {
        stage: 'database_migration',
        actor: auth.user?.email || 'admin',
        metadata: {
          dataIntegrityPassed,
          indexes: indexNames,
        },
      }
    );

    return NextResponse.json({
      success: true,
      migration: '20261127_add_synccheckpoint_additive',
      databaseIsolation: isolation,
      preMigration: {
        syncLogAlreadyExists,
        syncCheckpointAlreadyExists,
        auditLogCount: preAuditLogCount,
      },
      postMigration: {
        syncLogExists: syncLogExistsNow,
        syncCheckpointExists: syncCheckpointExistsNow,
        auditLogCount: postAuditLogCount,
        indexes: indexNames,
      },
      accounts,
      accountsSummary: {
        total: accounts.length,
        intact: accounts.length - changedCount,
        changed: changedCount,
        filtered: target.filtered,
        unresolved: target.unresolved,
      },
      overallStatus: changedCount === 0 ? 'INTACT' : 'CHANGED',
      dataIntegrityVerified: dataIntegrityPassed,
      message: dataIntegrityPassed
        ? 'Migration thành công! Cấu trúc SyncLog và SyncCheckpoint đã sẵn sàng và toàn bộ dữ liệu lịch sử được bảo toàn.'
        : 'Cảnh báo: Phát hiện sai lệch số liệu sau migration.',
    });
  } catch (error: unknown) {
    console.error('Migration execution error:', error);
    const message = error instanceof Error ? error.message : 'Unknown migration error';
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
