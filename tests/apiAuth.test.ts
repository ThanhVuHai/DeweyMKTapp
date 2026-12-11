import test from 'node:test';
import assert from 'node:assert/strict';
import { SINGLE_USER_PASSWORD } from '../src/lib/auth';
import { isDemoResetEnabled } from '../src/lib/demoReset';
import * as overview from '../src/app/api/dashboard/overview/route';
import * as executive from '../src/app/api/dashboard/executive/route';
import * as adsOptimization from '../src/app/api/dashboard/ads-optimization/route';
import * as contentPerformance from '../src/app/api/dashboard/content-performance/route';
import * as funnel from '../src/app/api/dashboard/funnel/route';
import * as qlDiagnosis from '../src/app/api/dashboard/ql-diagnosis/route';
import * as kpis from '../src/app/api/kpis/route';
import * as kpiById from '../src/app/api/kpis/[id]/route';
import * as contentMappings from '../src/app/api/content-mappings/route';
import * as autoParse from '../src/app/api/content-mappings/auto-parse/route';
import * as recommendations from '../src/app/api/recommendations/route';
import * as recommendationById from '../src/app/api/recommendations/[id]/route';
import * as grades from '../src/app/api/filters/grades/route';
import * as seed from '../src/app/api/sync/seed/route';

const BASE = 'http://localhost:3000';
const idParams = { params: Promise.resolve({ id: 'any-id' }) };

type Handler = (req: Request) => Promise<Response>;
const PROTECTED: Array<[string, string, Handler]> = [
  ['GET', '/api/dashboard/overview?dateFrom=2026-12-01&dateTo=2026-12-04', overview.GET],
  ['GET', '/api/dashboard/executive', executive.GET],
  ['GET', '/api/dashboard/ads-optimization', adsOptimization.GET],
  ['GET', '/api/dashboard/content-performance', contentPerformance.GET],
  ['GET', '/api/dashboard/funnel', funnel.GET],
  ['GET', '/api/dashboard/ql-diagnosis?dateFrom=2026-12-01&dateTo=2026-12-04', qlDiagnosis.GET],
  ['GET', '/api/kpis', kpis.GET],
  ['POST', '/api/kpis', kpis.POST],
  ['DELETE', '/api/kpis/any-id', req => kpiById.DELETE(req, idParams)],
  ['GET', '/api/content-mappings', contentMappings.GET],
  ['POST', '/api/content-mappings', contentMappings.POST],
  ['POST', '/api/content-mappings/auto-parse', autoParse.POST],
  ['GET', '/api/recommendations', recommendations.GET],
  ['POST', '/api/recommendations', recommendations.POST],
  ['PATCH', '/api/recommendations/any-id', req => recommendationById.PATCH(req, idParams)],
  ['GET', '/api/filters/grades', grades.GET],
  ['GET', '/api/sync/seed', seed.GET],
];

for (const [method, path, handler] of PROTECTED) {
  test(`DEW-103: unauthenticated ${method} ${path} returns 401`, async () => {
    const res = await handler(new Request(`${BASE}${path}`, { method, body: method === 'GET' ? undefined : '{}' }));
    assert.equal(res.status, 401);
    const body = (await res.json()) as { errorCode?: string };
    assert.equal(body.errorCode, 'AUTH_REQUIRED');
  });

  test(`DEW-103: forged role header or wrong bearer token on ${method} ${path} still returns 401`, async () => {
    const res = await handler(
      new Request(`${BASE}${path}`, {
        method,
        body: method === 'GET' ? undefined : '{}',
        headers: { 'x-user-role': 'admin', authorization: 'Bearer wrong-token' },
      })
    );
    assert.equal(res.status, 401);
  });
}

test('DEW-103: authenticated caller passes the guard (demo reset status, no DB access)', async () => {
  const original = process.env.ENABLE_DEMO_RESET;
  try {
    delete process.env.ENABLE_DEMO_RESET;
    const res = await seed.GET(
      new Request(`${BASE}/api/sync/seed`, { headers: { authorization: `Bearer ${SINGLE_USER_PASSWORD}` } })
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { enabled: false });
  } finally {
    if (original === undefined) delete process.env.ENABLE_DEMO_RESET;
    else process.env.ENABLE_DEMO_RESET = original;
  }
});

test('DEW-103: demo reset is enabled only outside production with ENABLE_DEMO_RESET=true', () => {
  assert.equal(isDemoResetEnabled({ NODE_ENV: 'development', ENABLE_DEMO_RESET: 'true' }), true);
  assert.equal(isDemoResetEnabled({ NODE_ENV: 'production', ENABLE_DEMO_RESET: 'true' }), false);
  assert.equal(isDemoResetEnabled({ NODE_ENV: 'development' }), false);
  assert.equal(isDemoResetEnabled({ NODE_ENV: 'development', ENABLE_DEMO_RESET: '1' }), false);
  assert.equal(isDemoResetEnabled({ NODE_ENV: 'test', ENABLE_DEMO_RESET: 'TRUE' }), false);
});

test('DEW-103: POST /api/sync/seed returns 403 when demo reset is disabled, even when authenticated', async () => {
  const original = process.env.ENABLE_DEMO_RESET;
  try {
    delete process.env.ENABLE_DEMO_RESET;
    const res = await seed.POST(
      new Request(`${BASE}/api/sync/seed`, {
        method: 'POST',
        headers: { authorization: `Bearer ${SINGLE_USER_PASSWORD}` },
      })
    );
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { errorCode?: string }).errorCode, 'DEMO_RESET_DISABLED');
  } finally {
    if (original === undefined) delete process.env.ENABLE_DEMO_RESET;
    else process.env.ENABLE_DEMO_RESET = original;
  }
});

test('DEW-103: POST /api/sync/seed still requires auth when demo reset is enabled', async () => {
  const original = process.env.ENABLE_DEMO_RESET;
  try {
    process.env.ENABLE_DEMO_RESET = 'true';
    const res = await seed.POST(new Request(`${BASE}/api/sync/seed`, { method: 'POST' }));
    assert.equal(res.status, 401);
  } finally {
    if (original === undefined) delete process.env.ENABLE_DEMO_RESET;
    else process.env.ENABLE_DEMO_RESET = original;
  }
});
