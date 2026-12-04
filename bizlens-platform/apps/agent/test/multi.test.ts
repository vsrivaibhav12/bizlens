import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../server/src/app.ts';
import { migrate, openDb, type Db } from '../../server/src/db.ts';
// @ts-ignore plain JS
import { buildBooks, startMock } from './mock-tally.js';
// @ts-ignore plain JS
import { config, configure } from '../src/config.js';
// @ts-ignore plain JS
import { runSync } from '../src/sync.js';
// @ts-ignore plain JS
import { createRunner } from '../src/runner.js';

let db: Db, app: FastifyInstance, mock: any, second: any, serverUrl = '', adm = '';
const ids: number[] = [], tokens: string[] = [];
const call = async (method: string, url: string, tok: string | null, body?: unknown) => {
  const res = await app.inject({ method: method as any, url, headers: tok ? { authorization: `Bearer ${tok}` } : {}, payload: body as any });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
};
const count = async (id: number) => Number((await db.query<{ n: string }>('SELECT count(*)::text AS n FROM vouchers WHERE company_id=$1', [id]))[0].n);

beforeAll(async () => {
  second = buildBooks({ vouchers: 300, seed: 5 });
  second.company = 'Demo Traders Unit 2';
  mock = await startMock({ vouchers: 500, bloat: 3, seed: 11, extraBooks: [second] });
  db = await openDb({ url: undefined, dir: null });
  await migrate(db);
  app = await buildApp(db, { webDir: '/nonexistent' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  serverUrl = `http://127.0.0.1:${(app.server.address() as any).port}`;
  adm = (await call('POST', '/api/auth/register', null, { orgName: 'Firm', name: 'Asha', email: 'a@firm.test', password: 'correct horse' })).body.token;
  for (const name of [mock.books.company, second.company]) {
    const id = (await call('POST', '/api/companies', adm, { name, source: 'tally', industry: 'Trading', tallyCompany: name })).body.id;
    ids.push(id);
    tokens.push((await call('POST', `/api/companies/${id}/agent-token`, adm, { label: 'test' })).body.token);
  }
});
afterAll(async () => { await mock.close(); await app.close(); await db.close(); });

describe('one agent, many companies', () => {
  it('reads an old single-company settings file as a list of one', () => {
    configure({ serverUrl, agentToken: 'agt_x', tallyCompany: 'Solo Co', companies: undefined });
    expect(config.companies).toEqual([{ tallyCompany: 'Solo Co', agentToken: 'agt_x' }]);
  });
  it('lists both open companies from Tally', async () => {
    const { fetchCompanies, createFetchContext } = await import('../src/fetcher.js');
    configure({ serverUrl, tallyUrl: mock.url, companies: [] });
    const names = (await fetchCompanies(createFetchContext())).data.map((c: any) => c.name);
    expect(names.sort()).toEqual([mock.books.company, second.company].sort());
  });
  it('syncs each company into its own BizLens company, one at a time', async () => {
    configure({ serverUrl, tallyUrl: mock.url, historyYears: 0, chunkVouchers: 120, companies: [
      { tallyCompany: mock.books.company, agentToken: tokens[0] }, { tallyCompany: second.company, agentToken: tokens[1] }] });
    let active = 0, peak = 0;
    const sync = async (o: any) => { active++; peak = Math.max(peak, active); try { return await runSync({ ...o, today: '2027-03-31' }); } finally { active--; } };
    const runner = createRunner({ sync });
    for (const co of config.companies) runner.run(co, 'test');
    await runner.idle();
    expect(peak).toBe(1);
    expect(await count(ids[0])).toBe(mock.books.vs.length);
    expect(await count(ids[1])).toBe(second.vs.length);
    expect(mock.books.vs.length).not.toBe(second.vs.length);
    expect([...runner.states.values()].map((s: any) => s.lastError)).toEqual([null, null]);
  });
  it('shows one company as disconnected while the other keeps syncing', async () => {
    const c = (await call('POST', `/api/companies/${ids[1]}/pairing-code`, adm)).body.code;
    expect((await call('POST', '/api/agent/pair', null, { code: c, tallyCompany: second.company })).status).toBe(200);   // revokes tokens[1]
    await call('POST', `/api/companies/${ids[0]}/sync-request`, adm);
    const runner = createRunner({ sync: (o: any) => runSync({ ...o, today: '2027-03-31' }) });
    await runner.tick();
    await runner.idle();
    const [a, b] = [...runner.states.values()] as any[];
    expect(a.lastError).toBeNull();
    expect(a.lastResult).toMatch(/^OK/);
    expect(b.lastError).toBe('Disconnected from BizLens. Pair this company again.');
    // pairing again clears the message on the next poll, without waiting for the next scheduled sync
    const again = await call('POST', '/api/agent/pair', null, { code: (await call('POST', `/api/companies/${ids[1]}/pairing-code`, adm)).body.code, tallyCompany: second.company });
    configure({ serverUrl, tallyUrl: mock.url, companies: [config.companies[0], { tallyCompany: second.company, agentToken: again.body.token }] });
    await runner.tick(); await runner.idle();
    expect(b.lastError).toBeNull();
  });
  it('a second agent process says so and exits instead of syncing twice', async () => {
    const { spawn } = await import('node:child_process');
    const env = { ...process.env, AGENT_PORT: '4399', BIZLENS_NO_BROWSER: '1', BIZLENS_AGENT_SETTINGS: 'C:/nonexistent/none.json' };
    const run = () => spawn(process.execPath, ['src/index.js'], { cwd: fileURLToPath(new URL('..', import.meta.url)), env });
    const first = run();
    await new Promise((r) => setTimeout(r, 1500));
    const second = run();
    let out = ''; second.stdout.on('data', (d) => (out += d)); second.stderr.on('data', (d) => (out += d));
    const code = await new Promise((r) => { second.on('exit', r); setTimeout(() => r('still running'), 4000); });
    first.kill(); second.kill();
    expect(code).toBe(0);
    expect(out).toMatch(/already running/);
  });
});
