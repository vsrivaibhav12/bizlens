import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.ts';
import { migrate, openDb, type Db } from '../src/db.ts';
import { makeBooks } from '../../../packages/engine/test/fixtures.ts';

let db: Db, app: FastifyInstance;
let admin = '', otherOrg = '', clientTok = '';
let tallyId = 0, manualId = 0, agentToken = '';
const books = makeBooks();
const ver = (v: number, l: number, extra: Record<string, unknown> = {}) => ({ sentVouchers: v, sentLedgers: l, tallyCount: v, countMatch: true, sourceChanged: false, gaps: [], ...extra });

const call = async (method: string, url: string, token: string | null, body?: unknown) => {
  const res = await app.inject({ method: method as any, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as any });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
};

beforeAll(async () => {
  db = await openDb({ url: undefined, dir: null });
  await migrate(db);
  app = await buildApp(db, { webDir: '/nonexistent' });
});
afterAll(async () => { await app.close(); await db.close(); });

describe('accounts and isolation', () => {
  it('first sign-up creates an org admin; later sign-up is closed', async () => {
    const r = await call('POST', '/api/auth/register', null, { orgName: 'Firm A', name: 'Asha', email: 'asha@firm-a.test', password: 'correct horse' });
    expect(r.status).toBe(200); admin = r.body.token;
    expect((await call('POST', '/api/auth/register', null, { orgName: 'Firm B', name: 'Bob', email: 'bob@b.test', password: 'correct horse' })).status).toBe(403);
  });
  it('rejects wrong passwords and unauthenticated calls', async () => {
    expect((await call('POST', '/api/auth/login', null, { email: 'asha@firm-a.test', password: 'nope-nope' })).status).toBe(401);
    expect((await call('GET', '/api/companies', null)).status).toBe(401);
    expect((await call('GET', '/api/companies', 'garbage.token')).status).toBe(401);
  });
  it('a second organisation cannot see the first one\'s companies', async () => {
    process.env.ALLOW_SIGNUP = '1';
    const r = await call('POST', '/api/auth/register', null, { orgName: 'Firm B', name: 'Bob', email: 'bob@b.test', password: 'correct horse' });
    delete process.env.ALLOW_SIGNUP;
    otherOrg = r.body.token;
    const mk = await call('POST', '/api/companies', admin, { name: 'Fixture Traders', source: 'tally', industry: 'Trading', tallyCompany: 'Fixture Traders' });
    tallyId = mk.body.id;
    expect((await call('GET', `/api/companies/${tallyId}`, otherOrg)).status).toBe(404);
    expect((await call('GET', '/api/companies', otherOrg)).body).toEqual([]);
  });
});

describe('agent sync → analysis', () => {
  it('issues an agent token once and refuses unknown tokens', async () => {
    const t = await call('POST', `/api/companies/${tallyId}/agent-token`, admin, { label: 'Office PC' });
    expect(t.body.token).toMatch(/^agt_/); agentToken = t.body.token;
    expect((await call('GET', '/api/agent/poll', 'agt_bogus')).status).toBe(401);
    expect((await call('GET', '/api/agent/poll', agentToken)).body.companyId).toBe(tallyId);
  });
  it('ingests a full sync in chunks', async () => {
    const b = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
    const syncId = b.body.syncId;
    const send = (kind: string, rows: unknown[]) => call('POST', '/api/agent/sync/data', agentToken, { syncId, kind, rows });
    expect((await send('groups', books.groups)).status).toBe(200);
    expect((await send('ledgers', books.ledgers)).status).toBe(200);
    for (let i = 0; i < books.vouchers.length; i += 150) expect((await send('vouchers', books.vouchers.slice(i, i + 150))).status).toBe(200);
    expect((await send('pendingBills', books.pendingBills)).status).toBe(200);
    expect((await send('stockItems', books.stock)).status).toBe(200);
    expect((await send('bogus', [])).status).toBe(400);
    expect((await call('POST', '/api/agent/sync/end', agentToken, { syncId, ok: true, asOf: books.to, verification: ver(books.vouchers.length, books.ledgers.length) })).status).toBe(200);
  });
  it('explains each page in plain language and keeps companies private', async () => {
    const st = await call('GET', `/api/companies/${tallyId}/story`, admin);
    expect(st.status).toBe(200);
    expect(st.body.mode).toBe('tally');
    expect(st.body.pages.costs.question).toBe('Where does money go?');
    expect(Object.keys(st.body.pages).sort()).toEqual(['cash', 'costs', 'customers', 'decisions', 'home', 'products']);
    expect((await call('GET', `/api/companies/${tallyId}/story`, otherOrg)).status).toBe(404);
    expect((await call('GET', `/api/companies/${tallyId}/story`, null)).status).toBe(401);
  });
  it('returns the same numbers the engine produces from the original books', async () => {
    const a = await call('GET', `/api/companies/${tallyId}/analysis`, admin);
    expect(a.status).toBe(200);
    expect(a.body.mode).toBe('tally');
    expect(a.body.reconcile.status).toBe('verified');
    expect(a.body.bs.imbalance).toBeCloseTo(0, 0);
    expect(a.body.customers.rows[0].name).toBe('Alpha Traders');
    expect(a.body.findings.length).toBeGreaterThan(3);
  });
  it('removes vouchers deleted in Tally on the next sync of the same window', async () => {
    const before = (await db.query<{ n: string }>('SELECT count(*)::text n FROM vouchers WHERE company_id=$1', [tallyId]))[0].n;
    const b = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
    const keep = books.vouchers.slice(1);
    await call('POST', '/api/agent/sync/data', agentToken, { syncId: b.body.syncId, kind: 'groups', rows: books.groups });
    await call('POST', '/api/agent/sync/data', agentToken, { syncId: b.body.syncId, kind: 'ledgers', rows: books.ledgers });
    for (let i = 0; i < keep.length; i += 150) await call('POST', '/api/agent/sync/data', agentToken, { syncId: b.body.syncId, kind: 'vouchers', rows: keep.slice(i, i + 150) });
    await call('POST', '/api/agent/sync/end', agentToken, { syncId: b.body.syncId, ok: true, verification: ver(keep.length, books.ledgers.length) });
    const after = (await db.query<{ n: string }>('SELECT count(*)::text n FROM vouchers WHERE company_id=$1', [tallyId]))[0].n;
    expect(Number(after)).toBe(Number(before) - 1);
    // restore for later tests
    const r = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
    for (const [kind, rows] of [['groups', books.groups], ['ledgers', books.ledgers], ['pendingBills', books.pendingBills], ['stockItems', books.stock]] as const) await call('POST', '/api/agent/sync/data', agentToken, { syncId: r.body.syncId, kind, rows });
    for (let i = 0; i < books.vouchers.length; i += 150) await call('POST', '/api/agent/sync/data', agentToken, { syncId: r.body.syncId, kind: 'vouchers', rows: books.vouchers.slice(i, i + 150) });
    await call('POST', '/api/agent/sync/end', agentToken, { syncId: r.body.syncId, ok: true, verification: ver(books.vouchers.length, books.ledgers.length) });
  });
  it('refuses to publish a sync that fails verification and keeps the previous complete version', async () => {
    const count = async () => Number((await db.query<{ n: string }>('SELECT count(*)::text n FROM vouchers WHERE company_id=$1', [tallyId]))[0].n);
    const before = await count();
    const attempt = async (verification: unknown, vouchers = books.vouchers.slice(2)) => {
      const b = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
      const id = b.body.syncId;
      await call('POST', '/api/agent/sync/data', agentToken, { syncId: id, kind: 'groups', rows: books.groups });
      await call('POST', '/api/agent/sync/data', agentToken, { syncId: id, kind: 'ledgers', rows: books.ledgers });
      await call('POST', '/api/agent/sync/data', agentToken, { syncId: id, kind: 'vouchers', rows: vouchers });
      return call('POST', '/api/agent/sync/end', agentToken, { syncId: id, ok: true, asOf: books.to, verification });
    };
    const codes = (r: any) => r.body.reasons.map((x: any) => x.code);
    const n = books.vouchers.length - 2, L = books.ledgers.length;
    expect(codes(await attempt(ver(n, L, { countMatch: false, tallyCount: n + 5 })))).toContain('count-mismatch');
    expect(codes(await attempt(ver(n, L, { sourceChanged: true })))).toContain('source-changed');
    expect(codes(await attempt(ver(n, L, { gaps: [{ from: '2025-01-01', to: '2025-01-31' }] })))).toContain('coverage-gap');
    expect(codes(await attempt(ver(n + 10, L)))).toContain('upload-incomplete');
    expect(codes(await attempt(ver(n, L, { unidentified: 1 })))).toContain('unidentifiable-vouchers');
    expect(codes(await attempt(undefined))).toContain('no-report');
    expect(await count()).toBe(before);
    expect((await db.query<{ n: string }>("SELECT count(*)::text n FROM stage_vouchers"))[0].n).toBe('0');
    const runs = await call('GET', `/api/companies/${tallyId}`, admin);
    expect(runs.body.syncs[0].status).toBe('rejected');
    expect(runs.body.syncs[0].reasons.length).toBeGreaterThan(0);
  });
  it('does not change live data while a sync is still uploading', async () => {
    const before = (await db.query<{ n: string }>('SELECT count(*)::text n FROM vouchers WHERE company_id=$1', [tallyId]))[0].n;
    const b = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
    await call('POST', '/api/agent/sync/data', agentToken, { syncId: b.body.syncId, kind: 'vouchers', rows: books.vouchers.slice(0, 5) });
    expect((await db.query<{ n: string }>('SELECT count(*)::text n FROM vouchers WHERE company_id=$1', [tallyId]))[0].n).toBe(before);
    await call('POST', '/api/agent/sync/end', agentToken, { syncId: b.body.syncId, ok: false });
  });
  it('a failed sync leaves existing data untouched', async () => {
    const b = await call('POST', '/api/agent/sync/begin', agentToken, { from: books.from, to: books.to, mode: 'full' });
    await call('POST', '/api/agent/sync/end', agentToken, { syncId: b.body.syncId, ok: false, note: 'Tally went away' });
    const a = await call('GET', `/api/companies/${tallyId}/analysis`, admin);
    expect(a.body.customers.rows.length).toBeGreaterThan(0);
  });
});

describe('tally features over the API', () => {
  it('drills a figure down to ledgers and a ledger down to vouchers', async () => {
    const f = await call('GET', `/api/companies/${tallyId}/trace/figure?key=revenue`, admin);
    expect(f.body.ledgers[0].ledger).toBe('Sales - Domestic');
    const l = await call('GET', `/api/companies/${tallyId}/trace/ledger?name=Rent`, admin);
    expect(l.body.count).toBe(12);
    const v = await call('GET', `/api/companies/${tallyId}/trace/voucher?id=${l.body.vouchers[0].id}`, admin);
    expect(v.body.entries.length).toBe(2);
  });
  it('advisor confirmation of a cost class changes the numbers and persists', async () => {
    const before = (await call('GET', `/api/companies/${tallyId}/analysis`, admin)).body.report.monthly.cmPct;
    await call('PUT', `/api/companies/${tallyId}/classification`, admin, { ledger: 'Rent', cls: 'variable' });
    const after = await call('GET', `/api/companies/${tallyId}/analysis`, admin);
    expect(after.body.report.monthly.cmPct).toBeLessThan(before);
    expect(after.body.classification.find((c: any) => c.ledger === 'Rent').source).toBe('manual');
    await call('PUT', `/api/companies/${tallyId}/classification`, admin, { ledger: 'Rent', cls: 'fixed', reset: true });
  });
  it('the owner-language cost review saves a bucket plus tags and keeps the bridge reconciled', async () => {
    const put = await call('PUT', `/api/companies/${tallyId}/classification`, admin, { items: [{ ledger: 'Depreciation', bucket: 'fixed', tags: ['noncash'] }, { ledger: 'Rent', bucket: 'variable', varShare: 0.4, tags: [] }] });
    expect(put.status).toBe(200);
    const a = (await call('GET', `/api/companies/${tallyId}/analysis`, admin)).body;
    expect(Math.abs(a.bridge.residual)).toBeLessThan(1);
    const rent = a.owner.lines.find((l: any) => l.ledger === 'Rent');
    expect(rent.variable).toBeCloseTo(rent.amount * 0.4, 0);
    expect(a.owner.nonCash).toBeGreaterThan(0);
    await call('PUT', `/api/companies/${tallyId}/classification`, admin, { items: [{ ledger: 'Rent', reset: true }, { ledger: 'Depreciation', reset: true }] });
  });
  it('home is built from the owner model and goals track progress with reasons', async () => {
    const h = await call('GET', `/api/companies/${tallyId}/home`, admin);
    expect(h.status).toBe(200);
    expect(h.body.home.glance.salesPerMonth).toBeGreaterThan(0);
    expect(h.body.home.attention.length).toBeLessThanOrEqual(3);
    const cur = h.body.home.glance.profitPerMonth;
    const g = await call('POST', `/api/companies/${tallyId}/goals`, admin, { type: 'profit', target: cur + 50000 });
    expect(g.status).toBe(200);
    const list = await call('GET', `/api/companies/${tallyId}/goals`, admin);
    expect(list.body.goals[0].gapReason).toMatch(/short/);
    expect((await call('GET', `/api/companies/${tallyId}/home`, admin)).body.home.glance.goal.progress).toBe(0);
    expect((await call('POST', `/api/companies/${tallyId}/goals`, admin, { type: 'nonsense', target: 1 })).status).toBe(400);
    await call('PATCH', `/api/companies/${tallyId}/goals/${g.body.id}`, admin, { status: 'dropped' });
  });
  it('simulate, stress and goal work', async () => {
    const s = await call('POST', `/api/companies/${tallyId}/simulate`, admin, { decisions: [{ type: 'hire', count: 1, costPerMonth: 40000, startMonth: 1 }] });
    expect(s.body.summary.profit12.delta).toBeCloseTo(-480000, 0);
    expect((await call('POST', `/api/companies/${tallyId}/stress`, admin, {})).body.runs).toBe(2000);
    expect((await call('POST', `/api/companies/${tallyId}/goal`, admin, { target: 9e7 })).body.gap).toBeGreaterThan(0);
  });
  it('rejects invalid simulation decisions', async () => {
    expect((await call('POST', `/api/companies/${tallyId}/simulate`, admin, { decisions: [{ type: 'hire', count: -1, costPerMonth: 40000, startMonth: 1 }] })).status).toBe(400);
    expect((await call('POST', `/api/companies/${tallyId}/stress`, admin, { decisions: [{ type: 'loan', amount: 100000, ratePct: 12, tenureMonths: 24, startMonth: 13, purpose: 'cash' }] })).status).toBe(400);
  });
  it('stores a budget and explains the variance', async () => {
    await call('PUT', `/api/companies/${tallyId}/budget`, admin, { lines: [{ month: '2025-06', key: 'Rent', amount: 40000 }, { month: '2025-06', key: '#sales', amount: 1000000 }] });
    const v = await call('GET', `/api/companies/${tallyId}/budget/variance`, admin);
    expect(v.body.rows.find((r: any) => r.label === 'Rent').variance).toBe(10000);
  });
  it('history, alerts and actions work; benchmarks stay hidden below 5 peers', async () => {
    const h = await call('GET', `/api/companies/${tallyId}/history`, admin);
    expect(h.body.length).toBeGreaterThan(6);
    expect((await call('GET', `/api/companies/${tallyId}/benchmarks`, admin)).body.available).toBe(false);
    const created = await call('POST', `/api/companies/${tallyId}/actions`, admin, { title: 'Chase Delta Retail', metricKey: 'dso', advice: 'weekly call' });
    expect(created.status).toBe(200);
    const list = await call('GET', `/api/companies/${tallyId}/actions`, admin);
    expect(list.body[0].metric_key).toBe('dso');
    expect((await call('PATCH', `/api/companies/${tallyId}/actions/${created.body.id}`, admin, { status: 'done' })).status).toBe(200);
  });
  it('benchmarks appear with 5+ peers in the same industry and org', async () => {
    for (let i = 0; i < 5; i++) {
      const c = (await call('POST', '/api/companies', admin, { name: `Peer ${i}`, source: 'manual', industry: 'Trading' })).body.id;
      await db.query('INSERT INTO metric_snapshots (company_id, period, industry, metrics) VALUES ($1,$2,$3,$4)', [c, '2026-03', 'Trading', JSON.stringify({ period: '2026-03', sales: 1, netProfit: 1, grossMargin: 0.2 + i * 0.02, cmPct: 0.3 + i * 0.02, opPct: 0.1, fcPct: 0.2, fixedMonthly: 1, dso: 30 + i * 5, dio: 40, dpo: 30, cashRunway: 3 + i, deRatio: 0.5, cash: 1, topCustShare: 0.2, overdueShare: 0.1, deadStockShare: 0, salesGrowth: 0.01 * i, score: 600, shortfallWeek: null })]);
    }
    const b = await call('GET', `/api/companies/${tallyId}/benchmarks`, admin);
    expect(b.body.available).toBe(true);
    expect(b.body.rows.length).toBeGreaterThan(4);
    expect(JSON.stringify(b.body)).not.toContain('Peer 0'); // no identities
  });
});

describe('manual entry (no Tally)', () => {
  const inputs = (k: number) => ({ R: 1200000 + k * 50000, VC: 700000, FC: 300000, PUR: 600000, INT: 10000, BS_CASH: 400000, BS_INV: 200000, BS_AR: 300000, BS_AP: 250000, BS_EQ: 800000, BS_STB: 0, BS_LTB: 100000 });
  it('creates a manual company, saves periods and analyses them', async () => {
    manualId = (await call('POST', '/api/companies', admin, { name: 'No-Tally Foods', source: 'manual', industry: 'Food' })).body.id;
    for (let k = 0; k < 4; k++) expect((await call('PUT', `/api/companies/${manualId}/manual-periods`, admin, { periodEnd: `2026-0${k + 1}-28`, label: `M${k + 1}`, months: 1, inputs: inputs(k) })).status).toBe(200);
    const a = await call('GET', `/api/companies/${manualId}/analysis`, admin);
    expect(a.body.mode).toBe('manual');
    expect(a.body.errors).toEqual([]);
    expect(a.body.report.monthly.Rm).toBe(1350000);
    expect(a.body.history).toHaveLength(4);
    expect(a.body.forecast.sales.point).toHaveLength(6);
    expect(a.body.score.total).toBeGreaterThan(0);
  });
  it('validation errors are reported, not thrown', async () => {
    await call('PUT', `/api/companies/${manualId}/manual-periods`, admin, { periodEnd: '2026-09-28', label: 'Bad', months: 1, inputs: { R: 0 } });
    const a = await call('GET', `/api/companies/${manualId}/analysis`, admin);
    expect(a.body.errors.length).toBeGreaterThan(0);
  });
  it('simulator works for manual companies too', async () => {
    await db.query('DELETE FROM manual_periods WHERE company_id=$1 AND label=$2', [manualId, 'Bad']);
    const s = await call('POST', `/api/companies/${manualId}/simulate`, admin, { decisions: [{ type: 'growth', salesPct: 10, startMonth: 1 }] });
    expect(s.status).toBe(200);
    expect(s.body.summary.profit12.delta).toBeGreaterThan(0);
  });
});

describe('client role', () => {
  it('an owner (client role) sees only their companies, can confirm their own costs, connect their own Tally, and cannot administer', async () => {
    const u = await call('POST', '/api/users', admin, { name: 'Client', email: 'client@x.test', password: 'client-pass-1', role: 'client', companyIds: [tallyId] });
    expect(u.status).toBe(200);
    clientTok = (await call('POST', '/api/auth/login', null, { email: 'client@x.test', password: 'client-pass-1' })).body.token;
    const list = await call('GET', '/api/companies', clientTok);
    expect(list.body.map((c: any) => c.id)).toEqual([tallyId]);
    expect((await call('GET', `/api/companies/${manualId}/analysis`, clientTok)).status).toBe(404);
    expect((await call('GET', `/api/companies/${tallyId}/analysis`, clientTok)).status).toBe(200);
    expect((await call('PUT', `/api/companies/${tallyId}/classification`, clientTok, { items: [{ ledger: 'Rent', reset: true }] })).status).toBe(200);
    expect((await call('PUT', `/api/companies/${manualId}/classification`, clientTok, { items: [{ ledger: 'Rent', reset: true }] })).status).toBe(404);
    expect((await call('PATCH', `/api/companies/${tallyId}`, clientTok, { name: 'Hijack' })).status).toBe(403);
    expect((await call('POST', `/api/companies/${tallyId}/agent-token`, clientTok, {})).status).toBe(200);
    expect((await call('POST', `/api/companies/${tallyId}/sync-request`, clientTok, {})).status).toBe(200);
    expect((await call('GET', '/api/users', clientTok)).status).toBe(403);
  });
  it('an owner can add goals, save owner inputs, drill into a stock item, and enter figures for their own typed-in company', async () => {
    expect((await call('POST', `/api/companies/${tallyId}/goals`, clientTok, { type: 'fixed', target: 1 })).status).toBe(200);
    const inp = await call('PUT', `/api/companies/${tallyId}/owner-inputs`, clientTok, { principalPerMonth: 20000, financingRate: 0.12, plannedCapex: [{ week: 3, amount: 100000, label: 'Van' }] });
    expect(inp.status).toBe(200);
    expect((await call('GET', `/api/companies/${tallyId}/owner-inputs`, clientTok)).body.owner.plannedCapex[0].label).toBe('Van');
    const item = await call('GET', `/api/companies/${tallyId}/trace/item?name=Widget`, clientTok);
    expect(item.status).toBe(200);
    expect(item.body.count).toBeGreaterThan(0);
    expect(item.body.sold.qty).toBeGreaterThan(0);
    expect(item.body.vouchers[0].id).toBeTruthy();
    for (const key of ['revenue', 'receivables', 'cash', 'inventory']) expect((await call('GET', `/api/companies/${tallyId}/trace/figure?key=${key}`, clientTok)).status).toBe(200);
    const mk = await call('POST', '/api/users', admin, { name: 'Baker', email: 'baker@x.test', password: 'baker-pass-1', role: 'client', companyIds: [manualId] });
    expect(mk.status).toBe(200);
    const bt = (await call('POST', '/api/auth/login', null, { email: 'baker@x.test', password: 'baker-pass-1' })).body.token;
    const body = { periodEnd: '2026-10-28', label: 'Oct', months: 1, inputs: { R: 100000, VC: 60000, FC: 20000, PUR: 50000, INT: 0, BS_CASH: 10000, BS_INV: 5000, BS_AR: 8000, BS_AP: 6000 } };
    expect((await call('PUT', `/api/companies/${manualId}/manual-periods`, bt, body)).status).toBe(200);
    expect((await call('PUT', `/api/companies/${tallyId}/manual-periods`, bt, body)).status).toBe(404);
  });
});

/* Keep this last: pairing revokes the company's earlier agent tokens. */
describe('pairing codes', () => {
  const code = async (tok: string | null = admin, id = tallyId) => (await call('POST', `/api/companies/${id}/pairing-code`, tok)).body;
  const pair = (c: string, tallyCompany = 'Fixture Traders') => call('POST', '/api/agent/pair', null, { code: c, tallyCompany });
  let first = '';

  it('creates a 6 character code and swaps it once for a working agent token', async () => {
    const c = await code();
    expect(c.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(Date.parse(c.expiresAt)).toBeGreaterThan(Date.now());
    const p = await pair(c.code);
    expect(p.status).toBe(200);
    expect(p.body.token).toMatch(/^agt_/);
    expect(p.body.companyId).toBe(tallyId);
    first = p.body.token;
    expect((await call('GET', '/api/agent/poll', first)).status).toBe(200);
    const again = await pair(c.code);
    expect(again.status).toBe(400);
    expect(again.body.error).toMatch(/already used/);
  });
  it('says plainly when a code is wrong', async () => {
    const p = await pair('ZZZZZZ');
    expect(p.status).toBe(400);
    expect(p.body.error).toMatch(/not right/);
  });
  it('refuses an expired code', async () => {
    const c = await code();
    await db.query("UPDATE pairing_codes SET expires_at = now() - interval '1 minute'");
    const p = await pair(c.code);
    expect(p.status).toBe(400);
    expect(p.body.error ?? p.body.message).toMatch(/expired/);
  });
  it('a new pairing cancels the earlier agent token and a new code replaces an unused one', async () => {
    const old = await code();
    const fresh = await code();
    expect((await pair(old.code)).status).toBe(400);
    const p = await pair(fresh.code);
    expect(p.status).toBe(200);
    expect((await call('GET', '/api/agent/poll', first)).status).toBe(401);
    expect((await call('GET', '/api/agent/poll', p.body.token)).status).toBe(200);
  });
  it('refuses a different Tally company when the books already hold another one, and keeps the code', async () => {
    const c = await code();
    const bad = await pair(c.code, 'Some Other Co');
    expect(bad.status).toBe(400);
    expect(bad.body.error ?? bad.body.message).toMatch(/holds books from Fixture Traders/);
    expect((await pair(c.code)).status).toBe(200);
  });
  it('only people who can open the company can create a code, and only for Tally companies', async () => {
    expect((await call('POST', `/api/companies/${tallyId}/pairing-code`, otherOrg)).status).toBe(404);
    expect((await call('POST', `/api/companies/${tallyId}/pairing-code`, null)).status).toBe(401);
    expect((await call('POST', `/api/companies/${manualId}/pairing-code`, admin)).status).toBe(400);
  });
  it('stops guessing after 10 wrong codes from one address', async () => {
    const app2 = await buildApp(db, { webDir: '/nonexistent' });
    const go = async () => (await app2.inject({ method: 'POST', url: '/api/agent/pair', payload: { code: 'ZZZZZZ', tallyCompany: 'x' } })).statusCode;
    for (let i = 0; i < 10; i++) expect(await go()).toBe(400);
    expect(await go()).toBe(429);
    await app2.close();
  });
  it('a code can be used only once even when two requests arrive together', async () => {
    const c = await code();
    const [a, b] = await Promise.all([pair(c.code), pair(c.code)]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    const live = await db.query<{ n: string }>('SELECT count(*)::text AS n FROM agent_tokens WHERE company_id=$1 AND revoked_at IS NULL', [tallyId]);
    expect(live[0].n).toBe('1');
  });
  it('a good pairing does not give back guesses already spent', async () => {
    const app2 = await buildApp(db, { webDir: '/nonexistent' });
    const go = async (c: string) => (await app2.inject({ method: 'POST', url: '/api/agent/pair', remoteAddress: '10.9.9.9', payload: { code: c, tallyCompany: 'Fixture Traders' } })).statusCode;
    for (let i = 0; i < 9; i++) expect(await go('ZZZZZZ')).toBe(400);
    expect(await go((await code()).code)).toBe(200);
    expect(await go('ZZZZZZ')).toBe(400);
    expect(await go('ZZZZZZ')).toBe(429);
    await app2.close();
  });
  it('the agent download needs the public address unless it is opened on this machine', async () => {
    const get = (host: string) => app.inject({ method: 'GET', url: '/agent/bizlens-agent.zip', headers: { authorization: `Bearer ${admin}`, host } });
    const prev = process.env.PUBLIC_URL; delete process.env.PUBLIC_URL;
    const r = await get('bizlens.example');
    expect(r.statusCode).toBe(404);
    expect(r.body).toMatch(/PUBLIC_URL/);
    expect((await get('localhost:8091')).body).not.toMatch(/PUBLIC_URL/);
    if (prev !== undefined) process.env.PUBLIC_URL = prev;
  });
});
