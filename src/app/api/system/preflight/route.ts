import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { verifyAuth } from '@/lib/auth';
import { MetaApiService, isMockToken } from '@/lib/meta';
import {
  getDatabaseEndpointInfo,
  verifyDatabaseIsolation,
  IsolationStatus,
} from '@/lib/sync/preflightGuard';
import { batchProcess } from '@/lib/sync/metaSyncEngine';
import {
  loadSystemCheckAccounts,
  summarizeAccountStatuses,
  type SystemCheckAccount,
} from '@/lib/system/accountTargets';

type DataMode = 'LIVE' | 'MOCK' | 'UNKNOWN';

export interface AccountPreflight {
  /** Internal AdAccount.id (UUID). */
  id: string;
  /** Meta ad account ID (act_...). */
  accountId: string;
  accountName: string;
  currency: string;
  accountStatus: string | null;
  connectionName: string | null;
  dataMode: DataMode;
  tokenValid: boolean;
  hasAdsRead: boolean;
  accessible: boolean;
  status: 'READY' | 'BLOCKED';
  blockers: string[];
}

export interface PreflightResponse {
  success: boolean;
  timestamp: string;
  environment: {
    vercelEnv: string;
    region: string;
    deploymentUrl: string;
  };
  git: {
    branch: string;
    commit: string;
    commitMessage?: string;
  };
  database: {
    connected: boolean;
    isLocal: boolean;
    isNeon: boolean;
    isPooled: boolean;
    maskedHost: string;
    databaseName?: string;
    error?: string;
  };
  databaseIsolation: {
    status: IsolationStatus;
    isIsolated: boolean;
    actualEndpointId: string;
    expectedEndpointId: string | null;
    message: string;
    reason?: string;
  };
  meta: {
    connectionExists: boolean;
    connectionName?: string;
    status?: string;
    dataMode: DataMode | 'MIXED';
    tokenValid: boolean;
    hasAdsRead: boolean;
    hasBusinessManagement: boolean;
    userName?: string;
    error?: string;
  };
  /** Per-account readiness (all linked ACTIVE accounts, or the requested ones). */
  accounts: AccountPreflight[];
  accountsSummary: {
    total: number;
    ready: number;
    blocked: number;
    filtered: boolean;
    unresolved: string[];
  };
  task2Readiness: {
    /** READY = every account ready; PARTIAL = some; BLOCKED = none or a global blocker. */
    status: 'READY' | 'PARTIAL' | 'BLOCKED';
    /** Global blockers followed by per-account blockers (prefixed with the account). */
    blockers: string[];
    canExecuteSync: boolean;
  };
}

export async function GET(request: Request) {
  try {
    // 1. Existing server-side authentication protection
    const auth = await verifyAuth(request);
    if (!auth.authenticated) {
      return NextResponse.json(
        { error: 'Chưa đăng nhập. Vui lòng đăng nhập lại để xem thông tin chẩn đoán hệ thống.' },
        { status: 401 }
      );
    }

    const blockers: string[] = [];

    // 2. Vercel runtime environment & Git metadata
    const vercelEnv = process.env.VERCEL_ENV || process.env.NODE_ENV || 'development';
    const region = process.env.VERCEL_REGION || 'local';
    const deploymentUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000';
    const gitBranch = process.env.VERCEL_GIT_COMMIT_REF || 'stage-1a-meta-read-only';
    const gitCommit = (process.env.VERCEL_GIT_COMMIT_SHA || '8b87075').slice(0, 7);
    const gitCommitMessage = process.env.VERCEL_GIT_COMMIT_MESSAGE || '';

    // 3. Database connectivity using a read-only query
    let dbConnected = false;
    let dbError: string | undefined = undefined;
    try {
      // Light non-mutating check
      await prisma.$queryRaw`SELECT 1 as connected`;
      dbConnected = true;
    } catch (err: unknown) {
      dbConnected = false;
      dbError = (err as Error).message;
      blockers.push(`Kết nối Database thất bại: ${dbError}`);
    }

    // 4. Effective database endpoint & isolation verification
    const endpointInfo = getDatabaseEndpointInfo();
    const isolationResult = verifyDatabaseIsolation();

    if (isolationResult.status !== 'PASS') {
      blockers.push(`Cách ly Database chưa đạt PASS (${isolationResult.status}): ${isolationResult.message}`);
    }

    // 5. Meta connections and per-account readiness (DEW-105: no hardcoded account)
    const { searchParams } = new URL(request.url);
    let target: Awaited<ReturnType<typeof loadSystemCheckAccounts>>;
    try {
      target = await loadSystemCheckAccounts(searchParams);
    } catch (accountsErr: unknown) {
      // DB unavailable: report it as a blocker instead of failing the whole diagnosis.
      blockers.push(`Lỗi truy vấn danh sách tài khoản quảng cáo: ${(accountsErr as Error).message}`);
      target = { kind: 'ok', filtered: false, accounts: [], unresolved: [] };
    }
    if (target.kind === 'not_found') {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'ACCOUNT_NOT_FOUND',
          error: `Không tìm thấy tài khoản quảng cáo: ${target.requested.join(', ') || '(trống)'}`,
        },
        { status: 404 }
      );
    }

    let connectionExists = false;
    let connectionName: string | undefined = undefined;
    let connectionStatus: string | undefined = undefined;
    let userName: string | undefined = undefined;
    let metaError: string | undefined = undefined;
    let hasBusinessManagement = false;
    const accountResults: AccountPreflight[] = [];

    try {
      const latestConnection = await prisma.metaConnection.findFirst({ orderBy: { createdAt: 'desc' } });
      if (latestConnection) {
        connectionExists = true;
        connectionName = latestConnection.connectionName;
        connectionStatus = latestConnection.status;
      } else {
        blockers.push('Chưa tìm thấy bản ghi MetaConnection nào trong cơ sở dữ liệu.');
      }

      if (target.accounts.length === 0 && connectionExists) {
        blockers.push(
          target.filtered
            ? 'Không có tài khoản nào khớp bộ lọc.'
            : 'Chưa có tài khoản quảng cáo ACTIVE nào được liên kết.'
        );
      }

      // Token permissions: one live check per distinct connection (read-only GET).
      type TokenCheck = {
        dataMode: DataMode;
        valid: boolean;
        hasAdsRead: boolean;
        hasBusinessManagement: boolean;
        userName?: string;
        error?: string;
      };
      const connections = new Map<string, NonNullable<SystemCheckAccount['metaConnection']>>();
      for (const a of target.accounts) {
        if (a.metaConnection) connections.set(a.metaConnection.id, a.metaConnection);
      }
      const tokenChecks = new Map<string, TokenCheck>();
      await Promise.all(
        Array.from(connections.values()).map(async conn => {
          const isMock = isMockToken(MetaApiService.getDecryptedToken(conn));
          const check: TokenCheck = {
            dataMode: isMock ? 'MOCK' : 'LIVE',
            valid: false,
            hasAdsRead: false,
            hasBusinessManagement: false,
          };
          try {
            const tokenInfo = await MetaApiService.getTokenPermissions(conn);
            check.valid = !!tokenInfo.valid;
            check.hasAdsRead = !!tokenInfo.hasAdsRead;
            check.hasBusinessManagement = !!tokenInfo.hasBusinessManagement;
            check.userName = tokenInfo.userName;
          } catch (tokErr: unknown) {
            check.error = (tokErr as Error).message;
          }
          tokenChecks.set(conn.id, check);
        })
      );

      // Account accessibility: bounded concurrency to respect Meta rate limits.
      const checked = await batchProcess(target.accounts, 5, async (account): Promise<AccountPreflight> => {
        const accountBlockers: string[] = [];
        const token = account.metaConnection ? tokenChecks.get(account.metaConnection.id) : undefined;
        let accessible = false;
        let accountName = account.accountName;

        if (account.status !== 'ACTIVE') {
          accountBlockers.push(`Tài khoản không ở trạng thái ACTIVE (${account.status ?? 'không rõ'}).`);
        }
        if (!token) {
          accountBlockers.push('Tài khoản chưa gắn MetaConnection hợp lệ.');
        } else {
          if (token.error) accountBlockers.push(`Kiểm tra Token Meta thất bại: ${token.error}`);
          else if (!token.valid) accountBlockers.push('Token Meta không hợp lệ.');
          else if (!token.hasAdsRead) accountBlockers.push("Token Meta thiếu quyền bắt buộc 'ads_read'.");
          if (token.dataMode === 'MOCK') {
            accountBlockers.push('Kết nối đang ở chế độ MOCK (Token Demo). Cần Token Meta thật để đồng bộ.');
          }
          if (token.valid && token.hasAdsRead && account.metaConnection) {
            try {
              const accInfo = await MetaApiService.getAdAccount(account.accountId, account.metaConnection);
              if (accInfo) {
                accessible = true;
                accountName = accInfo.accountName || accountName;
              }
            } catch (accErr: unknown) {
              accountBlockers.push(`Không thể truy cập tài khoản trên Meta: ${(accErr as Error).message}`);
            }
          }
        }

        return {
          id: account.id,
          accountId: account.accountId,
          accountName,
          currency: account.currency,
          accountStatus: account.status,
          connectionName: account.metaConnection?.connectionName ?? null,
          dataMode: token?.dataMode ?? 'UNKNOWN',
          tokenValid: !!token?.valid,
          hasAdsRead: !!token?.hasAdsRead,
          accessible,
          status: accountBlockers.length === 0 && accessible ? 'READY' : 'BLOCKED',
          blockers: accountBlockers,
        };
      });
      accountResults.push(...checked);

      const firstToken = Array.from(tokenChecks.values())[0];
      userName = firstToken?.userName;
      hasBusinessManagement =
        tokenChecks.size > 0 && Array.from(tokenChecks.values()).every(t => t.hasBusinessManagement);
      metaError = firstToken?.error;
    } catch (queryErr: unknown) {
      metaError = (queryErr as Error).message;
      blockers.push(`Lỗi truy vấn thông tin MetaConnection từ DB: ${metaError}`);
    }

    const tokenModes = new Set(accountResults.map(a => a.dataMode));
    const dataMode: PreflightResponse['meta']['dataMode'] =
      tokenModes.size === 0 ? 'UNKNOWN' : tokenModes.size === 1 ? Array.from(tokenModes)[0] : 'MIXED';
    const globalBlocked = blockers.length > 0 || isolationResult.status !== 'PASS';
    const overallStatus = summarizeAccountStatuses(accountResults, globalBlocked);
    const readyCount = accountResults.filter(a => a.status === 'READY').length;
    const allBlockers = [
      ...blockers,
      ...accountResults.flatMap(a => a.blockers.map(b => `${a.accountName} (${a.accountId}): ${b}`)),
    ];
    const canExecuteSync = overallStatus !== 'BLOCKED';

    const responsePayload: PreflightResponse = {
      success: true,
      timestamp: new Date().toISOString(),
      environment: {
        vercelEnv,
        region,
        deploymentUrl,
      },
      git: {
        branch: gitBranch,
        commit: gitCommit,
        commitMessage: gitCommitMessage || undefined,
      },
      database: {
        connected: dbConnected,
        isLocal: endpointInfo.isLocal,
        isNeon: endpointInfo.isNeon,
        isPooled: endpointInfo.isPooled,
        maskedHost: endpointInfo.maskedHost,
        databaseName: endpointInfo.databaseName,
        error: dbError,
      },
      databaseIsolation: {
        status: isolationResult.status,
        isIsolated: isolationResult.isIsolated,
        actualEndpointId: isolationResult.actualEndpointId,
        expectedEndpointId: isolationResult.expectedEndpointId,
        message: isolationResult.message,
        reason: isolationResult.reason,
      },
      meta: {
        connectionExists,
        connectionName,
        status: connectionStatus,
        dataMode,
        tokenValid: accountResults.length > 0 && accountResults.every(a => a.tokenValid),
        hasAdsRead: accountResults.length > 0 && accountResults.every(a => a.hasAdsRead),
        hasBusinessManagement,
        userName,
        error: metaError,
      },
      accounts: accountResults,
      accountsSummary: {
        total: accountResults.length,
        ready: readyCount,
        blocked: accountResults.length - readyCount,
        filtered: target.filtered,
        unresolved: target.unresolved,
      },
      task2Readiness: {
        status: overallStatus,
        blockers: allBlockers,
        canExecuteSync,
      },
    };

    return NextResponse.json(responsePayload);
  } catch (err: unknown) {
    console.error('System Preflight API Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: (err as Error).message || 'Unknown internal preflight error',
      },
      { status: 500 }
    );
  }
}
