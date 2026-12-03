// Starts BizLens with sample data so you can look around without Tally:  npm run demo
// Sign in as demo@bizlens.test / demo-password-1   (client view: client@bizlens.test / demo-password-1)
import { buildApp } from '../apps/server/src/app.ts';
import { migrate, openDb } from '../apps/server/src/db.ts';
import { makeBooks } from '../packages/engine/test/fixtures.ts';

const db = await openDb({ url: undefined, dir: null });
await migrate(db);
const app = await buildApp(db);
const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: '127.0.0.1' });

const call = async (method: string, url: string, token: string | null, body?: unknown) => {
  const res = await app.inject({ method: method as any, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload: body as any });
  if (res.statusCode >= 300) throw new Error(`${method} ${url} → ${res.statusCode} ${res.body}`);
  return res.body ? JSON.parse(res.body) : null;
};
const admin = (await call('POST', '/api/auth/register', null, { orgName: 'Demo Advisors LLP', name: 'Asha Rao', email: 'demo@bizlens.test', password: 'demo-password-1' })).token;

const books = makeBooks({ months: 24, seed: 11 });
const tally = (await call('POST', '/api/companies', admin, { name: 'Demo Traders (sample data)', source: 'tally', industry: 'Trading', tallyCompany: 'Demo Traders' })).id;
const agent = (await call('POST', `/api/companies/${tally}/agent-token`, admin, { label: 'demo' })).token;
const { syncId } = await call('POST', '/api/agent/sync/begin', agent, { from: books.from, to: books.to, mode: 'full' });
const send = (kind: string, rows: unknown[]) => call('POST', '/api/agent/sync/data', agent, { syncId, kind, rows });
await send('groups', books.groups); await send('ledgers', books.ledgers);
for (let i = 0; i < books.vouchers.length; i += 200) await send('vouchers', books.vouchers.slice(i, i + 200));
await send('pendingBills', books.pendingBills); await send('stockItems', books.stock);
await call('POST', '/api/agent/sync/end', agent, { syncId, ok: true, asOf: books.to, note: `${books.vouchers.length} vouchers (sample data)` });

const mk = (k: number, scale = 1) => ({ R: (1200000 + k * 60000) * scale, VC: 700000 * scale, FC: 330000 * scale, PUR: 640000 * scale, INT: 12000, BS_CASH: 400000 * scale, BS_INV: 220000 * scale, BS_AR: (300000 + k * 20000) * scale, BS_AP: 260000 * scale, BS_EQ: 800000 * scale, BS_STB: 0, BS_LTB: 100000 });
const manual = (await call('POST', '/api/companies', admin, { name: 'Sunrise Bakery (typed in)', source: 'manual', industry: 'Retail' })).id;
for (let k = 0; k < 6; k++) await call('PUT', `/api/companies/${manual}/manual-periods`, admin, { periodEnd: `2026-0${k + 1}-28`, label: `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'][k]} 2026`, months: 1, inputs: mk(k, 0.4) });
for (let p = 0; p < 5; p++) {   // sample peers so the benchmark screen has something to show
  const id = (await call('POST', '/api/companies', admin, { name: `Sample peer ${p + 1}`, source: 'manual', industry: 'Trading' })).id;
  for (let k = 0; k < 3; k++) await call('PUT', `/api/companies/${id}/manual-periods`, admin, { periodEnd: `2026-0${k + 1}-28`, label: `P${k + 1}`, months: 1, inputs: { ...mk(k, 0.8 + p * 0.1), VC: (620000 + p * 40000), FC: 300000 + p * 20000 } });
}
await call('POST', '/api/users', admin, { name: 'Vikram (client)', email: 'client@bizlens.test', password: 'demo-password-1', role: 'client', companyIds: [tally] });
console.log(`\nBizLens demo on http://127.0.0.1:${port}\n  advisor: demo@bizlens.test / demo-password-1\n  client:  client@bizlens.test / demo-password-1\n`);
