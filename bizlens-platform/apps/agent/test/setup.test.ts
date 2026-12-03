import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../server/src/app.ts';
import { migrate, openDb, type Db } from '../../server/src/db.ts';
// @ts-ignore plain JS
import { buildBooks, startMock } from './mock-tally.js';

const SETTINGS = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bizlens-setup-')), 'settings.json');
process.env.BIZLENS_AGENT_SETTINGS = SETTINGS;

let db: Db, app: FastifyInstance, mock: any, second: any, serverUrl = '', adm = '', setupSrv: http.Server, port = 0;
let ids: number[] = [], autostart: boolean[] = [];
const call = async (method: string, url: string, tok: string | null, body?: unknown) => {
  const res = await app.inject({ method: method as any, url, headers: tok ? { authorization: `Bearer ${tok}` } : {}, payload: body as any });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
};
const hit = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}) => new Promise<{ status: number; body: any }>((resolve, reject) => {
  const data = body === undefined ? undefined : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { host: '127.0.0.1:4318', ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
    let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => { let b: any = t; try { b = JSON.parse(t); } catch { /* html */ } resolve({ status: res.statusCode!, body: b }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const code = async (i: number) => (await call('POST', `/api/companies/${ids[i]}/pairing-code`, adm)).body.code as string;

beforeAll(async () => {
  second = buildBooks({ vouchers: 300, seed: 5 }); second.company = 'Demo Traders Unit 2';
  mock = await startMock({ vouchers: 200, seed: 11, extraBooks: [second] });
  db = await openDb({ url: undefined, dir: null }); await migrate(db);
  app = await buildApp(db, { webDir: '/nonexistent' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  serverUrl = `http://127.0.0.1:${(app.server.address() as any).port}`;
  adm = (await call('POST', '/api/auth/register', null, { orgName: 'Firm', name: 'Asha', email: 'a@firm.test', password: 'correct horse' })).body.token;
  for (const name of [mock.books.company, second.company])
    ids.push((await call('POST', '/api/companies', adm, { name, source: 'tally', industry: 'Trading', tallyCompany: name })).body.id);
  const { configure } = await import('../src/config.js');
  configure({ serverUrl, tallyUrl: mock.url });
  const { createSetupRoutes } = await import('../src/setup.js');
  const { fetchCompanies, createFetchContext } = await import('../src/fetcher.js');
  const { saveSettings, config } = await import('../src/config.js');
  const routes = createSetupRoutes({
    fetchCompanies: async () => (await fetchCompanies(createFetchContext())).data.map((c: any) => c.name),
    pair: async (url: string, c: string, tallyCompany: string) => {
      const res = await fetch(`${url}/api/agent/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c, tallyCompany }) });
      const j: any = await res.json(); if (!res.ok) throw new Error(j.error || `Server answered ${res.status}`); return j;
    },
    save: (patch: any) => saveSettings(patch), config, startAutostart: (on: boolean) => autostart.push(on)
  });
  setupSrv = http.createServer((req, res) => { if (!routes.handle(req, res)) { res.statusCode = 404; res.end('x'); } });
  await new Promise<void>((r) => setupSrv.listen(0, '127.0.0.1', r));
  port = (setupSrv.address() as any).port;
});
afterAll(async () => { setupSrv.close(); await mock.close(); await app.close(); await db.close(); });

describe('agent setup page', () => {
  it('serves the page and lists the companies open in Tally', async () => {
    expect((await hit('GET', '/setup')).status).toBe(200);
    const r = await hit('GET', '/setup/tally');
    expect(r.body.ok).toBe(true);
    expect(r.body.companies.sort()).toEqual([mock.books.company, second.company].sort());
  });
  it('pairs each ticked company on its own: a wrong code does not block the good one', async () => {
    const good = await code(0);
    const r = await hit('POST', '/setup/pair', { serverUrl, items: [{ tallyCompany: mock.books.company, code: good }, { tallyCompany: second.company, code: 'ZZZZZZ' }] });
    expect(r.body.results.map((x: any) => x.ok)).toEqual([true, false]);
    expect(r.body.results[1].message).toBeTruthy();
    const saved = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    expect(saved.serverUrl).toBe(serverUrl);
    expect(saved.companies.map((c: any) => c.tallyCompany)).toEqual([mock.books.company]);
    expect(saved.companies[0].agentToken).toMatch(/^agt_/);
  });
  it('adds a second company later without losing the first', async () => {
    const r = await hit('POST', '/setup/pair', { serverUrl, items: [{ tallyCompany: second.company, code: await code(1) }] });
    expect(r.body.results[0].ok).toBe(true);
    const saved = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    expect(saved.companies.map((c: any) => c.tallyCompany).sort()).toEqual([mock.books.company, second.company].sort());
  });
  it('replaces an old entry for the same BizLens company instead of leaving it behind', async () => {
    const { saveSettings, config } = await import('../src/config.js');
    saveSettings({ companies: [{ tallyCompany: '', agentToken: 'agt_old', companyId: ids[0] }] });
    expect(config.companies[0].companyId).toBe(ids[0]);
    const r = await hit('POST', '/setup/pair', { serverUrl, items: [{ tallyCompany: mock.books.company, code: await code(0) }] });
    expect(r.body.results[0].ok).toBe(true);
    const saved = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    expect(saved.companies.map((c: any) => c.tallyCompany)).toEqual([mock.books.company]);
  });
  it('turns start with Windows on and off', async () => {
    expect((await hit('POST', '/setup/autostart', { on: true })).body.ok).toBe(true);
    expect((await hit('POST', '/setup/autostart', { on: false })).body.ok).toBe(true);
    expect(autostart).toEqual([true, false]);
  });
  it('refuses requests that are not from this PC', async () => {
    expect((await hit('GET', '/setup/tally', undefined, { host: 'evil.test' })).status).toBe(403);
    expect((await hit('POST', '/setup/autostart', { on: true }, { origin: 'http://evil.test' })).status).toBe(403);
    expect((await hit('POST', '/setup/autostart', { on: false }, { origin: 'http://127.0.0.1:4318' })).status).toBe(200);
  });
  it('says what to do when TallyPrime is not answering', async () => {
    const { configure } = await import('../src/config.js');
    configure({ tallyUrl: 'http://127.0.0.1:1' });
    const r = await hit('GET', '/setup/tally');
    expect(r.body).toEqual({ ok: false, message: 'TallyPrime is not answering on port 9000. In TallyPrime, turn on the XML server on port 9000 and open your company, then retry.' });
  });
});
