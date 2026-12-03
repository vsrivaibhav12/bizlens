import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../server/src/app.ts';
import { migrate, openDb, type Db } from '../../server/src/db.ts';
// @ts-ignore plain JS
import { startMock } from './mock-tally.js';
// @ts-ignore plain JS
import { configure } from '../src/config.js';
// @ts-ignore plain JS
import { runSync } from '../src/sync.js';

let db: Db, app: FastifyInstance, mock: any, token = '', companyId = 0, serverUrl = '';

const call = async (method: string, url: string, tok: string | null, body?: unknown) => {
  const res = await app.inject({ method: method as any, url, headers: tok ? { authorization: `Bearer ${tok}` } : {}, payload: body as any });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
};

beforeAll(async () => {
  mock = await startMock({ vouchers: 500, bloat: 3, seed: 11 });
  db = await openDb({ url: undefined, dir: null });
  await migrate(db);
  app = await buildApp(db, { webDir: '/nonexistent' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  serverUrl = `http://127.0.0.1:${(app.server.address() as any).port}`;
  const r = await call('POST', '/api/auth/register', null, { orgName: 'Firm', name: 'Asha', email: 'a@firm.test', password: 'correct horse' });
  const adm = r.body.token;
  const c = await call('POST', '/api/companies', adm, { name: 'Demo Traders', source: 'tally', industry: 'Trading', tallyCompany: mock.books.company });
  companyId = c.body.id;
  token = (await call('POST', `/api/companies/${companyId}/agent-token`, adm, { label: 'test' })).body.token;
  (globalThis as any).__adm = adm;
});
afterAll(async () => { await mock.close(); await app.close(); await db.close(); });

describe('mock Tally → agent → server', () => {
  it('syncs the whole company and the server can analyse it', async () => {
    configure({ serverUrl, agentToken: token, tallyUrl: mock.url, tallyCompany: mock.books.company, historyYears: 0, chunkVouchers: 120 });
    const logs: string[] = [];
    const res = await runSync({ today: mock.books.to, log: (m: string) => logs.push(m) });
    expect(res.ok).toBe(true);
    const n = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM vouchers WHERE company_id=$1', [companyId]))[0].n;
    expect(Number(n)).toBe(mock.books.vs.length);
    const ledgers = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM ledgers WHERE company_id=$1', [companyId]))[0].n;
    expect(Number(ledgers)).toBe(mock.books.ledgers.length);
    const a = await call('GET', `/api/companies/${companyId}/analysis`, (globalThis as any).__adm);
    expect(a.status).toBe(200);
    expect(a.body.reconcile.status).toBe('verified');
    expect(a.body.reconcile.mismatches).toEqual([]);
    expect(a.body.reconcile.matched).toBeGreaterThan(100);
    expect(a.body.reconcile.unbalancedVouchers).toBe(0);
    expect(a.body.bs.imbalance ?? 0).toBeCloseTo(0, 0);
    expect(a.body.score).toBeTruthy();
    expect(logs.join(' ')).toContain('Tally reports 500');
  });
  it('a rejected sync leaves the previous books untouched', async () => {
    configure({ serverUrl, agentToken: token, tallyUrl: 'http://127.0.0.1:9', tallyCompany: mock.books.company, historyYears: 0 });
    await expect(runSync({ today: mock.books.to })).rejects.toBeTruthy();
    const n = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM vouchers WHERE company_id=$1', [companyId]))[0].n;
    expect(Number(n)).toBe(mock.books.vs.length);
    const last = (await db.query<{ status: string }>('SELECT status FROM sync_runs WHERE company_id=$1 ORDER BY id DESC LIMIT 1', [companyId]))[0];
    expect(last.status).toBe('failed');
  });
});

describe('trust gate end to end', () => {
  it('does not publish when Tally lists vouchers the detail read could not return, and keeps the live books', async () => {
    const before = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM vouchers WHERE company_id=$1', [companyId]))[0].n;
    const flaky = await startMock({ vouchers: 500, bloat: 3, seed: 11, dropFromDetail: [10, 11, 12] });
    try {
      configure({ serverUrl, agentToken: token, tallyUrl: flaky.url, tallyCompany: flaky.books.company, historyYears: 0, chunkVouchers: 120 });
      const logs: string[] = [];
      await expect(runSync({ today: flaky.books.to, log: (m: string) => logs.push(m) })).rejects.toThrow(/Not published|count|differ|gap|read/i);
      const after = (await db.query<{ n: string }>('SELECT count(*)::text AS n FROM vouchers WHERE company_id=$1', [companyId]))[0].n;
      expect(after).toBe(before);
      const last = (await db.query<{ status: string }>('SELECT status FROM sync_runs WHERE company_id=$1 ORDER BY id DESC LIMIT 1', [companyId]))[0];
      expect(['rejected', 'failed']).toContain(last.status);
    } finally { await flaky.close(); }
  });
});

describe('two financial years and large payloads', () => {
  let big: any, cid = 0, tok = '';
  beforeAll(async () => {
    big = await startMock({ vouchers: 700, bloat: 2, seed: 5, from: '2025-04-01', to: '2027-03-31' });
    const adm = (globalThis as any).__adm;
    cid = (await call('POST', '/api/companies', adm, { name: 'Two Year Co', source: 'tally', industry: 'Trading', tallyCompany: big.books.company })).body.id;
    tok = (await call('POST', `/api/companies/${cid}/agent-token`, adm, { label: 'x' })).body.token;
  });
  afterAll(async () => { await big.close(); });
  it('reconciles and balances over a 2-year window', async () => {
    configure({ serverUrl, agentToken: tok, tallyUrl: big.url, tallyCompany: big.books.company, historyYears: 1, chunkVouchers: 200 });
    expect((await runSync({ today: '2027-03-31' })).ok).toBe(true);
    const a = await call('GET', `/api/companies/${cid}/analysis`, (globalThis as any).__adm);
    expect(a.body.from).toBe('2025-04-01');
    expect(a.body.months).toBe(24);
    expect(a.body.reconcile.mismatches).toEqual([]);
    expect(a.body.reconcile.status).toBe('verified');
    expect(Math.abs(a.body.bs.imbalance)).toBeLessThan(1);
  });
  it('sends thousands of ledgers and bills without hitting request-size limits', async () => {
    // 6,000 ledgers (+ the stock ones) in one company: well over 1 MiB as a single request body
    const extra = Array.from({ length: 6000 }, (_, i) => ({ name: `Bulk ledger number ${i} with a deliberately long name to add weight`.padEnd(200, 'x'), parent: 'Sundry Debtors' }));
    const { syncId } = (await call('POST', '/api/agent/sync/begin', tok, { from: '2025-04-01', to: '2027-03-31', mode: 'full' })).body;
    const rows = extra.map((l) => ({ ...l, opening: 0, reportedClosing: 0 }));
    expect(JSON.stringify(rows).length).toBeGreaterThan(1024 * 1024);
    for (let i = 0; i < rows.length; i += 400) expect((await call('POST', '/api/agent/sync/data', tok, { syncId, kind: 'ledgers', rows: rows.slice(i, i + 400) })).status).toBe(200);
    await call('POST', '/api/agent/sync/end', tok, { syncId, ok: false, note: 'size test' });
  });
});
