import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyseManual, baseFromOwner, buildHome, explainManual, explainTally, currentValue, goalProgress, GOAL_TYPES, manualHome, type GoalDef, toLegacyCls, type CostTag, baseFromReport, benchmark, BENCH_METRICS, budgetVsActual, planGoal, simulate, stressTest, traceFigure, traceItem, traceLedger, traceVoucher,
  type Decision, type FigureKey, type Metrics, DEFAULT_THRESHOLDS
} from '@bizlens/engine';
import { buildZip } from './zip.ts';
import type { Db } from './db.ts';
import { hashPassword, hashToken, newAgentToken, newPairingCode, signToken, verifyPassword, verifyToken, type TokenUser } from './auth.ts';
import { forget, getAnalysis, getCompany, loadBudgets, loadManualPeriods, loadOverrides, refreshSnapshots, storeManualSnapshots, type CompanyRow } from './repo.ts';

declare module 'fastify' { interface FastifyRequest { user?: TokenUser; agentCompany?: number } }

const fail = (status: number, message: string) => Object.assign(new Error(message), { statusCode: status });
const str = (v: unknown, name: string, max = 200): string => {
  if (typeof v !== 'string' || !v.trim()) throw fail(400, `${name} is required`);
  if (v.length > max) throw fail(400, `${name} is too long`);
  return v.trim();
};
const num = (v: unknown, name: string): number => { const n = Number(v); if (!Number.isFinite(n)) throw fail(400, `${name} must be a number`); return n; };
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

export interface SyncReason { code: string; message: string }
/** Pure check of an agent's verification report against what the server staged. Empty list = safe to publish. */
export function verifySync(v: any, staged: { vouchers: number; ledgers: number; groups: number }): SyncReason[] {
  const out: SyncReason[] = [];
  if (!v || typeof v !== 'object') return [{ code: 'no-report', message: 'The agent sent no verification report.' }];
  if (Number(v.sentVouchers) !== staged.vouchers) out.push({ code: 'upload-incomplete', message: `Upload incomplete: the agent sent ${v.sentVouchers} vouchers but the server holds ${staged.vouchers}.` });
  if (Number(v.sentLedgers) !== staged.ledgers) out.push({ code: 'upload-incomplete', message: `Upload incomplete: ${v.sentLedgers} ledgers sent, ${staged.ledgers} received.` });
  if (v.countMatch === false) out.push({ code: 'count-mismatch', message: `Voucher count differs from Tally (Tally reports ${v.tallyCount}, read ${v.sentVouchers}).` });
  if (v.sourceChanged === true) out.push({ code: 'source-changed', message: 'Tally data changed while it was being read.' });
  if (Array.isArray(v.gaps) && v.gaps.length) out.push({ code: 'coverage-gap', message: `${v.gaps.length} date range(s) could not be read from Tally.` });
  if (staged.ledgers === 0 || staged.groups === 0) out.push({ code: 'masters-missing', message: 'Ledger or group masters are missing.' });
  if (Number(v.unidentified) > 0) out.push({ code: 'unidentifiable-vouchers', message: `${v.unidentified} voucher(s) could not be identified and were skipped. A complete, verifiable sync is required.` });
  return out;
}
async function clearStage(db: Db, cid: number) {
  for (const tbl of ['ledger_groups', 'ledgers', 'stock_items', 'pending_bills', 'vouchers']) await db.query(`DELETE FROM stage_${tbl} WHERE company_id=$1`, [cid]);
}

export async function buildApp(db: Db, opts: { webDir?: string } = {}): Promise<FastifyInstance> {
  // behind a reverse proxy set TRUST_PROXY=1 so each visitor keeps their own address (pairing limits, logs)
  const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024, trustProxy: process.env.TRUST_PROXY === '1' });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
  });
  app.setErrorHandler((err: any, _req, reply) => {
    const status = err.statusCode && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) console.error(err);
    reply.status(status).send({ error: status >= 500 ? 'Something went wrong on the server.' : err.message });
  });

  /* ── auth ── */
  const authUser = async (req: FastifyRequest) => {
    const h = req.headers.authorization ?? '';
    const t = h.startsWith('Bearer ') ? h.slice(7) : '';
    const u = t ? verifyToken(t) : null;
    if (!u) throw fail(401, 'Please sign in again.');
    req.user = u;
  };
  const authAgent = async (req: FastifyRequest) => {
    const h = req.headers.authorization ?? '';
    const t = h.startsWith('Bearer agt_') ? h.slice(7) : '';
    if (!t) throw fail(401, 'Agent token required.');
    const row = (await db.query<{ company_id: number; id: number }>('SELECT id, company_id FROM agent_tokens WHERE token_hash=$1 AND revoked_at IS NULL', [hashToken(t)]))[0];
    if (!row) throw fail(401, 'Unknown agent token.');
    await db.query('UPDATE agent_tokens SET last_seen=now() WHERE id=$1', [row.id]);
    req.agentCompany = row.company_id;
  };
  const companyFor = async (req: FastifyRequest): Promise<CompanyRow> => {
    const id = Number((req.params as any).id);
    const c = Number.isInteger(id) ? await getCompany(db, id) : null;
    const u = req.user!;
    if (!c || c.org_id !== u.org) throw fail(404, 'Company not found.');
    if (u.role === 'client') {
      const m = await db.query('SELECT 1 FROM company_members WHERE company_id=$1 AND user_id=$2', [c.id, u.uid]);
      if (!m.length) throw fail(404, 'Company not found.');
    }
    return c;
  };
  const staff = (req: FastifyRequest) => { if (req.user!.role === 'client') throw fail(403, 'Admins only.'); };

  const attempts = new Map<string, { n: number; until: number }>();
  const tooMany = (k: string) => { const a = attempts.get(k); return !!a && a.n >= 8 && a.until > Date.now(); };
  const noteFail = (k: string) => { const a = attempts.get(k); attempts.set(k, { n: (a && a.until > Date.now() ? a.n : 0) + 1, until: Date.now() + 10 * 60 * 1000 }); };

  app.post('/api/auth/register', async (req) => {
    const b = req.body as any;
    const count = Number((await db.query<{ n: string }>('SELECT count(*)::text AS n FROM users'))[0].n);
    if (count > 0 && process.env.ALLOW_SIGNUP !== '1') throw fail(403, 'Sign-up is closed. Ask your administrator for an account.');
    const email = str(b.email, 'email').toLowerCase();
    const pw = str(b.password, 'password', 200);
    if (pw.length < 8) throw fail(400, 'Password must be at least 8 characters.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail(400, 'Enter a valid email.');
    const org = (await db.query<{ id: number }>('INSERT INTO orgs (name) VALUES ($1) RETURNING id', [str(b.orgName, 'organisation name')]))[0];
    const u = (await db.query<{ id: number }>("INSERT INTO users (org_id, email, name, role, pw_hash) VALUES ($1,$2,$3,'admin',$4) RETURNING id", [org.id, email, str(b.name, 'name'), hashPassword(pw)]))[0];
    return { token: signToken({ uid: u.id, org: org.id, role: 'admin' }), user: { id: u.id, name: b.name, email, role: 'admin' } };
  });
  app.post('/api/auth/login', async (req) => {
    const b = req.body as any;
    const email = str(b.email, 'email').toLowerCase();
    const key = `${req.ip}|${email}`;
    if (tooMany(key)) throw fail(429, 'Too many attempts. Try again in a few minutes.');
    const u = (await db.query<any>('SELECT * FROM users WHERE email=$1', [email]))[0];
    if (!u || !verifyPassword(String(b.password ?? ''), u.pw_hash)) { noteFail(key); throw fail(401, 'Wrong email or password.'); }
    attempts.delete(key);
    return { token: signToken({ uid: u.id, org: u.org_id, role: u.role }), user: { id: u.id, name: u.name, email: u.email, role: u.role } };
  });
  app.get('/api/auth/dev-login', async (req) => {
    if (process.env.BYPASS_AUTH !== '1') throw fail(404, 'Dev login is not enabled.');
    let u = (await db.query<{ id: number; org_id: number; role: string }>('SELECT id, org_id, role FROM users ORDER BY id LIMIT 1'))[0];
    if (!u) {
      const org = (await db.query<{ id: number }>("INSERT INTO orgs (name) VALUES ('Local Dev') RETURNING id"))[0];
      u = (await db.query<{ id: number; org_id: number; role: string }>("INSERT INTO users (org_id, email, name, role, pw_hash) VALUES ($1,$2,$3,'admin',$4) RETURNING id, org_id, role", [org.id, 'dev@bizlens.local', 'Local Admin', hashPassword('bizlens123')]))[0];
    }
    const tokenUser: TokenUser = { uid: u.id, org: u.org_id, role: u.role as TokenUser['role'] };
    return { token: signToken(tokenUser), user: { id: u.id, name: 'Local Admin', email: 'dev@bizlens.local', role: u.role } };
  });
  app.get('/api/me', { preHandler: authUser }, async (req) => {
    const u = (await db.query<any>('SELECT u.id, u.name, u.email, u.role, o.name AS org FROM users u JOIN orgs o ON o.id=u.org_id WHERE u.id=$1', [req.user!.uid]))[0];
    if (!u) throw fail(401, 'Please sign in again.');
    return u;
  });

  /* ── users ── */
  app.get('/api/users', { preHandler: authUser }, async (req) => {
    if (req.user!.role !== 'admin') throw fail(403, 'Admins only.');
    return db.query('SELECT id, name, email, role FROM users WHERE org_id=$1 ORDER BY name', [req.user!.org]);
  });
  app.post('/api/users', { preHandler: authUser }, async (req) => {
    if (req.user!.role !== 'admin') throw fail(403, 'Admins only.');
    const b = req.body as any;
    const role = ['advisor', 'client', 'admin'].includes(b.role) ? b.role : 'client';
    const pw = str(b.password, 'password');
    if (pw.length < 8) throw fail(400, 'Password must be at least 8 characters.');
    const email = str(b.email, 'email').toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw fail(400, 'Enter a valid email.');
    if ((await db.query('SELECT 1 FROM users WHERE email=$1', [email])).length) throw fail(409, 'That email is already registered.');
    const u = (await db.query<{ id: number }>('INSERT INTO users (org_id, email, name, role, pw_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.user!.org, email, str(b.name, 'name'), role, hashPassword(pw)]))[0];
    for (const cid of Array.isArray(b.companyIds) ? b.companyIds : []) {
      const c = await getCompany(db, Number(cid));
      if (c && c.org_id === req.user!.org) await db.query('INSERT INTO company_members (company_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [c.id, u.id]);
    }
    return { id: u.id };
  });

  /* ── companies ── */
  app.get('/api/companies', { preHandler: authUser }, async (req) => {
    const u = req.user!;
    const rows = await db.query<any>(
      u.role === 'client'
        ? 'SELECT c.id, c.name, c.source, c.industry, c.last_sync_at, c.books_from, c.books_to, c.sync_requested FROM companies c JOIN company_members m ON m.company_id=c.id WHERE m.user_id=$1 AND c.org_id=$2 ORDER BY c.name'
        : 'SELECT id, name, source, industry, last_sync_at, books_from, books_to, sync_requested FROM companies WHERE org_id=$2 AND $1::int IS NOT NULL ORDER BY name', [u.uid, u.org]);
    return rows;
  });
  app.post('/api/companies', { preHandler: authUser }, async (req) => {
    staff(req);
    const b = req.body as any;
    const source = b.source === 'manual' ? 'manual' : 'tally';
    const c = (await db.query<{ id: number }>('INSERT INTO companies (org_id, name, source, industry, tally_company) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.user!.org, str(b.name, 'name'), source, typeof b.industry === 'string' && b.industry.trim() ? b.industry.trim().slice(0, 60) : 'General', source === 'tally' && typeof b.tallyCompany === 'string' ? b.tallyCompany.trim() : null]))[0];
    return { id: c.id };
  });
  app.get('/api/companies/:id', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const syncs = await db.query('SELECT id, started_at, finished_at, status, mode, window_from, window_to, vouchers, note, reasons, verification FROM sync_runs WHERE company_id=$1 ORDER BY id DESC LIMIT 5', [c.id]);
    const agent = (await db.query<{ last_seen: string | null }>('SELECT max(last_seen) AS last_seen FROM agent_tokens WHERE company_id=$1', [c.id]))[0];
    return { ...c, settings: c.settings, syncs, agentLastSeen: agent?.last_seen ?? null };
  });
  app.patch('/api/companies/:id', { preHandler: authUser }, async (req) => {
    staff(req);
    const c = await companyFor(req);
    const b = req.body as any;
    if (typeof b.name === 'string' && b.name.trim()) await db.query('UPDATE companies SET name=$1 WHERE id=$2', [b.name.trim().slice(0, 120), c.id]);
    if (typeof b.industry === 'string' && b.industry.trim()) await db.query('UPDATE companies SET industry=$1 WHERE id=$2', [b.industry.trim().slice(0, 60), c.id]);
    if (typeof b.tallyCompany === 'string') await db.query('UPDATE companies SET tally_company=$1 WHERE id=$2', [b.tallyCompany.trim() || null, c.id]);
    if (b.settings && typeof b.settings === 'object') {
      const s = { ...c.settings, ...b.settings };
      await db.query('UPDATE companies SET settings=$1, data_version=data_version+1 WHERE id=$2', [JSON.stringify(s), c.id]);
      forget(c.id);
    }
    return { ok: true };
  });
  app.delete('/api/companies/:id', { preHandler: authUser }, async (req) => {
    if (req.user!.role !== 'admin') throw fail(403, 'Admins only.');
    const c = await companyFor(req);
    await db.query('DELETE FROM companies WHERE id=$1', [c.id]);
    forget(c.id);
    return { ok: true };
  });
  app.post('/api/companies/:id/agent-token', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    if (c.source !== 'tally') throw fail(400, 'Only Tally companies use the agent.');
    const t = newAgentToken();
    await db.query('INSERT INTO agent_tokens (company_id, token_hash, label) VALUES ($1,$2,$3)', [c.id, hashToken(t), str((req.body as any)?.label ?? 'Office PC', 'label', 60)]);
    return { token: t, note: 'Copy this now — it is shown only once.' };
  });
  /* ── pairing: a short code shown in BizLens, typed once into the agent's setup page ── */
  app.post('/api/companies/:id/pairing-code', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    if (c.source !== 'tally') throw fail(400, 'Only Tally companies use the agent.');
    await db.query('DELETE FROM pairing_codes WHERE company_id=$1 AND used_at IS NULL', [c.id]);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newPairingCode();
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const clash = await db.query('SELECT 1 FROM pairing_codes WHERE code_hash=$1', [hashToken(code)]);
      if (clash.length) continue;
      await db.query('INSERT INTO pairing_codes (company_id, code_hash, expires_at) VALUES ($1,$2,$3)', [c.id, hashToken(code), expiresAt.toISOString()]);
      return { code, expiresAt: expiresAt.toISOString() };
    }
    throw fail(500, 'Could not create a code. Try again.');
  });
  const pairFailures = new Map<string, { n: number; until: number }>();
  app.post('/api/agent/pair', async (req) => {
    const ip = req.ip, now = Date.now();
    for (const [k, v] of pairFailures) if (v.until <= now) pairFailures.delete(k);
    const f = pairFailures.get(ip);
    if (f && f.until > now && f.n >= 10) throw fail(429, 'Too many wrong codes. Wait 15 minutes and try again.');
    const b = (req.body ?? {}) as any;
    const code = String(b.code ?? '').trim().toUpperCase();
    const tallyCompany = str(b.tallyCompany, 'tallyCompany', 200);
    const found = code ? (await db.query<{ id: number; company_id: number; used: boolean; expired: boolean }>('SELECT id, company_id, used_at IS NOT NULL AS used, expires_at <= now() AS expired FROM pairing_codes WHERE code_hash=$1', [hashToken(code)]))[0] : undefined;
    if (!found || found.used || found.expired) {
      const cur = f && f.until > now ? f : { n: 0, until: now + 15 * 60 * 1000 };
      pairFailures.set(ip, { n: cur.n + 1, until: cur.until });
      throw fail(400, !found ? 'That code is not right. Check the 6 characters, or create a new one in BizLens.' : found.used ? 'That code was already used. Create a new one in BizLens.' : 'That code has expired. Create a new one in BizLens.');
    }
    const row = found;
    const c = (await getCompany(db, row.company_id))!;
    if (c.last_sync_at && c.tally_company && c.tally_company !== tallyCompany) throw fail(400, `This BizLens company holds books from ${c.tally_company}. Add a new company for ${tallyCompany}.`);
    const token = newAgentToken();
    await db.tx(async (t) => {
      // claim the code first: of two requests carrying it, only one gets a row
      if (!(await t.query('UPDATE pairing_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id', [row.id])).length) throw fail(400, 'That code was already used. Create a new one in BizLens.');
      const id = (await t.query<{ id: number }>('INSERT INTO agent_tokens (company_id, token_hash, label) VALUES ($1,$2,$3) RETURNING id', [c.id, hashToken(token), 'Paired PC']))[0].id;
      await t.query('UPDATE agent_tokens SET revoked_at=now() WHERE company_id=$1 AND id<>$2 AND revoked_at IS NULL', [c.id, id]);
      await t.query('UPDATE companies SET tally_company=$1 WHERE id=$2', [tallyCompany, c.id]);
    });
    return { token, companyId: c.id, name: c.name };
  });
  app.post('/api/companies/:id/sync-request', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    await db.query('UPDATE companies SET sync_requested=true WHERE id=$1', [c.id]);
    return { ok: true };
  });

  /* ── agent sync protocol ── */
  app.get('/api/agent/poll', { preHandler: authAgent }, async (req) => {
    const c = (await getCompany(db, req.agentCompany!))!;
    return { companyId: c.id, name: c.name, tallyCompany: c.tally_company, syncRequested: c.sync_requested, lastSyncAt: c.last_sync_at };
  });
  app.post('/api/agent/sync/begin', { preHandler: authAgent }, async (req) => {
    const b = req.body as any;
    if (!isDate(b.from) || !isDate(b.to)) throw fail(400, 'from/to must be YYYY-MM-DD');
    const mode = b.mode === 'window' ? 'window' : 'full';
    await db.query("UPDATE sync_runs SET status='failed', finished_at=now(), note='Superseded by a newer sync' WHERE company_id=$1 AND status='running'", [req.agentCompany]);
    await clearStage(db, req.agentCompany!);
    const s = (await db.query<{ id: number }>('INSERT INTO sync_runs (company_id, window_from, window_to, mode) VALUES ($1,$2,$3,$4) RETURNING id', [req.agentCompany, b.from, b.to, mode]))[0];
    await db.query('UPDATE companies SET sync_requested=false WHERE id=$1', [req.agentCompany]);
    return { syncId: s.id };
  });
  const syncOwned = async (req: FastifyRequest, syncId: number) => {
    const s = (await db.query<any>('SELECT * FROM sync_runs WHERE id=$1 AND company_id=$2 AND status=$3', [syncId, req.agentCompany, 'running']))[0];
    if (!s) throw fail(404, 'Unknown or finished sync.');
    return s;
  };
  app.post('/api/agent/sync/data', { preHandler: authAgent }, async (req) => {
    const b = req.body as any;
    const sid = num(b.syncId, 'syncId');
    await syncOwned(req, sid);
    const cid = req.agentCompany!;
    const rows: any[] = Array.isArray(b.rows) ? b.rows : [];
    const chunked = async (width: number, build: (r: any) => unknown[], sqlHead: string, sqlTail: string) => {
      const per = Math.max(1, Math.floor(30000 / width));
      for (let i = 0; i < rows.length; i += per) {
        const part = rows.slice(i, i + per);
        const params: unknown[] = [];
        const vals = part.map((r, k) => { const p = build(r); params.push(...p); return `(${p.map((_, j) => `$${k * width + j + 1}`).join(',')})`; });
        await db.query(`${sqlHead} ${vals.join(',')} ${sqlTail}`, params);
      }
    };
    switch (b.kind) {
      case 'groups':
        await chunked(4, (r) => [cid, String(r.name), r.parent ?? null, sid], 'INSERT INTO stage_ledger_groups (company_id,name,parent,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET parent=EXCLUDED.parent, sync_id=EXCLUDED.sync_id');
        break;
      case 'ledgers':
        await chunked(8, (r) => [cid, String(r.name), String(r.parent ?? ''), Number(r.opening) || 0, r.reportedClosing == null ? null : Number(r.reportedClosing), r.gstin ?? null, r.creditPeriodDays ?? null, sid], 'INSERT INTO stage_ledgers (company_id,name,parent,opening,reported_closing,gstin,credit_period,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET parent=EXCLUDED.parent, opening=EXCLUDED.opening, reported_closing=EXCLUDED.reported_closing, gstin=EXCLUDED.gstin, credit_period=EXCLUDED.credit_period, sync_id=EXCLUDED.sync_id');
        break;
      case 'vouchers':
        await chunked(13, (r) => [cid, String(r.id), String(r.date), String(r.type ?? ''), String(r.baseType ?? 'other'), r.number ?? '', r.party ?? null, r.narration ?? '', !!r.cancelled, !!r.optional, JSON.stringify(r.entries ?? []), JSON.stringify(r.inventory ?? []), sid], 'INSERT INTO stage_vouchers (company_id,id,date,type,base_type,number,party,narration,cancelled,optional,entries,inventory,sync_id) VALUES', 'ON CONFLICT (company_id,id) DO UPDATE SET date=EXCLUDED.date,type=EXCLUDED.type,base_type=EXCLUDED.base_type,number=EXCLUDED.number,party=EXCLUDED.party,narration=EXCLUDED.narration,cancelled=EXCLUDED.cancelled,optional=EXCLUDED.optional,entries=EXCLUDED.entries,inventory=EXCLUDED.inventory,sync_id=EXCLUDED.sync_id');
        await db.query('UPDATE sync_runs SET vouchers=vouchers+$1 WHERE id=$2', [rows.length, sid]);
        break;
      case 'pendingBills':
        await chunked(9, (r) => [cid, String(r.ledger), String(r.ref ?? ''), r.billDate ?? null, r.dueDate ?? null, r.creditPeriodDays ?? null, Number(r.amount) || 0, !!r.isAdvance, sid], 'INSERT INTO stage_pending_bills (company_id,ledger,ref,bill_date,due_date,credit_days,amount,is_advance,sync_id) VALUES', '');
        break;
      case 'stockItems':
        await chunked(8, (r) => [cid, String(r.name), r.unit ?? null, Number(r.openingQty) || 0, Number(r.openingValue) || 0, Number(r.closingQty) || 0, Number(r.closingValue) || 0, sid], 'INSERT INTO stage_stock_items (company_id,name,unit,opening_qty,opening_value,closing_qty,closing_value,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET unit=EXCLUDED.unit,opening_qty=EXCLUDED.opening_qty,opening_value=EXCLUDED.opening_value,closing_qty=EXCLUDED.closing_qty,closing_value=EXCLUDED.closing_value,sync_id=EXCLUDED.sync_id');
        break;
      default: throw fail(400, 'Unknown data kind.');
    }
    return { ok: true, received: rows.length };
  });
  app.post('/api/agent/sync/end', { preHandler: authAgent }, async (req) => {
    const b = req.body as any;
    const sid = num(b.syncId, 'syncId');
    const s = await syncOwned(req, sid);
    const cid = req.agentCompany!;
    if (!b.ok) {
      await db.query("UPDATE sync_runs SET status='failed', finished_at=now(), note=$1 WHERE id=$2", [String(b.note ?? 'Agent reported failure').slice(0, 500), sid]);
      await clearStage(db, cid);
      return { ok: true };
    }
    // Trust gate: the server checks what it actually received against what the agent says it read.
    const cnt = async (tbl: string) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${tbl} WHERE company_id=$1 AND sync_id=$2`, [cid, sid]))[0].n);
    const staged = { vouchers: await cnt('stage_vouchers'), ledgers: await cnt('stage_ledgers'), groups: await cnt('stage_ledger_groups') };
    const reasons = verifySync(b.verification, staged);
    if (reasons.length) {
      await db.query("UPDATE sync_runs SET status='rejected', finished_at=now(), note=$1, verification=$2, reasons=$3 WHERE id=$4", ['Not published: ' + reasons.map((r) => r.message).join(' '), JSON.stringify(b.verification ?? null), JSON.stringify(reasons), sid]);
      await clearStage(db, cid);
      return { ok: false, rejected: true, reasons };
    }
    await db.tx(async (t) => {
      // masters & pending bills are replaced wholesale; vouchers only inside the synced window
      for (const tbl of ['ledger_groups', 'ledgers', 'stock_items', 'pending_bills']) {
        await t.query(`DELETE FROM ${tbl} WHERE company_id=$1`, [cid]);
        await t.query(`INSERT INTO ${tbl} SELECT * FROM stage_${tbl} WHERE company_id=$1 AND sync_id=$2`, [cid, sid]);
      }
      await t.query('DELETE FROM vouchers WHERE company_id=$1 AND date>=$2 AND date<=$3', [cid, s.window_from, s.window_to]);
      await t.query('DELETE FROM vouchers WHERE company_id=$1 AND id IN (SELECT id FROM stage_vouchers WHERE company_id=$1 AND sync_id=$2)', [cid, sid]);
      await t.query('INSERT INTO vouchers SELECT * FROM stage_vouchers WHERE company_id=$1 AND sync_id=$2', [cid, sid]);
      const range = (await t.query<{ mn: string; mx: string }>('SELECT min(date) AS mn, max(date) AS mx FROM vouchers WHERE company_id=$1', [cid]))[0];
      const from = s.mode === 'full' ? s.window_from : (await t.query<{ books_from: string | null }>('SELECT books_from FROM companies WHERE id=$1', [cid]))[0].books_from ?? s.window_from;
      const to = s.window_to > (range?.mx ?? '') ? s.window_to : range?.mx ?? s.window_to;
      await t.query('UPDATE companies SET books_from=$1, books_to=$2, as_of=$3, last_sync_at=now(), data_version=data_version+1 WHERE id=$4', [from, to, typeof b.asOf === 'string' && isDate(b.asOf) ? b.asOf : to, cid]);
      await t.query("UPDATE sync_runs SET status='ok', finished_at=now(), note=$1, verification=$2 WHERE id=$3", [String(b.note ?? '').slice(0, 500), JSON.stringify(b.verification ?? null), sid]);
      for (const tbl of ['ledger_groups', 'ledgers', 'stock_items', 'pending_bills', 'vouchers']) await t.query(`DELETE FROM stage_${tbl} WHERE company_id=$1`, [cid]);
    });
    forget(cid);
    const c = (await getCompany(db, cid))!;
    refreshSnapshots(db, c).catch((e) => console.error('snapshot refresh failed', e));
    return { ok: true };
  });

  /* ── analysis ── */
  const rangeOf = (req: FastifyRequest) => {
    const q = req.query as any;
    return { from: isDate(q.from) ? q.from : undefined, to: isDate(q.to) ? q.to : undefined };
  };
  const manualNow = async (c: CompanyRow) => analyseManual(c.name, await loadManualPeriods(db, c.id), { ...DEFAULT_THRESHOLDS, ...(c.settings?.thresholds ?? {}) });

  app.get('/api/companies/:id/analysis', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    if (c.source === 'manual') return { ...(await manualNow(c)), mode: 'manual' as const };
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) return { mode: 'tally', empty: true, message: 'No data yet. Install the agent and run the first sync.' };
    return { mode: 'tally', ...e.bundle };
  });

  /* ── plain-language explanation of each owner page ── */
  app.get('/api/companies/:id/story', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const thr = { ...DEFAULT_THRESHOLDS, ...(c.settings?.thresholds ?? {}) };
    if (c.source === 'manual') { const pages = explainManual(await manualNow(c)); return Object.keys(pages).length ? { mode: 'manual', pages } : { mode: 'manual', empty: true }; }
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) return { mode: 'tally', empty: true };
    return { mode: 'tally', pages: explainTally(e.ix, e.bundle, thr) };
  });

  /* ── numbers only the owner knows: loan principal, planned purchases, withdrawals ── */
  app.put('/api/companies/:id/owner-inputs', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const b = (req.body ?? {}) as any;
    const cur = { ...(c.settings?.owner ?? {}) } as Record<string, unknown>;
    const money = (v: unknown, k: string) => { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e12) throw fail(400, `${k} must be a positive amount.`); return n; };
    for (const k of ['principalPerMonth', 'committedPerMonth', 'drawingsPerMonth']) if (k in b) { if (b[k] === null || b[k] === '') delete cur[k]; else cur[k] = money(b[k], k); }
    if ('financingRate' in b) { if (b.financingRate === null || b.financingRate === '') delete cur.financingRate; else { const r = Number(b.financingRate); if (!(r >= 0 && r <= 0.6)) throw fail(400, 'Financing rate must be between 0 and 60%.'); cur.financingRate = r; } }
    if ('plannedCapex' in b) cur.plannedCapex = (Array.isArray(b.plannedCapex) ? b.plannedCapex : []).slice(0, 12).map((x: any) => ({ week: Math.min(13, Math.max(1, Math.round(Number(x.week) || 1))), amount: money(x.amount, 'amount'), label: String(x.label ?? '').slice(0, 60) }));
    await db.query('UPDATE companies SET settings=$1, data_version=data_version+1 WHERE id=$2', [JSON.stringify({ ...c.settings, owner: cur }), c.id]);
    forget(c.id);
    return { ok: true, owner: cur };
  });
  app.get('/api/companies/:id/owner-inputs', { preHandler: authUser }, async (req) => ({ owner: (await companyFor(req)).settings?.owner ?? {} }));

  /* ── owner views: home and goals ── */
  const goalRows = async (cid: number) => db.query<any>("SELECT * FROM goals WHERE company_id=$1 AND status<>'dropped' ORDER BY (status='active') DESC, id", [cid]);
  const goalDef = (g: any): GoalDef => ({ type: g.type, target: g.target, baseline: g.baseline, startedOn: g.started_on, dueBy: g.due_by, plan: g.plan, note: g.note });
  app.get('/api/companies/:id/home', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    if (c.source === 'manual') { const h = manualHome(await manualNow(c)); return h ? { mode: 'manual', home: h } : { mode: 'manual', empty: true }; }
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) return { mode: 'tally', empty: true };
    const first = (await goalRows(c.id)).find((g: any) => g.status === 'active');
    const gp = first ? goalProgress(goalDef(first), e.bundle, e.bundle.to) : null;
    const meta = first ? GOAL_TYPES.find((t) => t.type === first.type) : null;
    return { mode: 'tally', home: buildHome(e.ix, e.bundle, first && gp && meta ? { title: meta.label, progress: gp.progress } : null) };
  });
  app.get('/api/companies/:id/goals', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const e = c.source === 'tally' ? await getAnalysis(db, c, rangeOf(req)) : null;
    if (!e) return { types: GOAL_TYPES, goals: [] };
    const base = baseFromOwner(e.bundle.report, e.bundle.owner);
    return { types: GOAL_TYPES, goals: (await goalRows(c.id)).map((g: any) => ({ id: g.id, type: g.type, state: g.status, note: g.note, plan: g.plan, dueBy: g.due_by, startedOn: g.started_on, ...goalProgress(goalDef(g), e.bundle, e.bundle.to, base) })) };
  });
  app.post('/api/companies/:id/goals', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const b = req.body as any;
    const meta = GOAL_TYPES.find((t) => t.type === b?.type);
    if (!meta) throw fail(400, 'Unknown goal.');
    const e = await getAnalysis(db, c);
    if (!e) throw fail(400, 'No data yet.');
    const baseline = currentValue(meta.type, e.bundle);
    if (baseline == null) throw fail(400, 'This goal cannot be measured yet.');
    const target = num(b.target, 'target');
    const r = (await db.query<{ id: number }>('INSERT INTO goals (company_id, type, target, baseline, started_on, due_by, note, plan, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [c.id, meta.type, target, baseline, e.bundle.to, isDate(b.dueBy) ? b.dueBy : null, typeof b.note === 'string' ? b.note.slice(0, 300) : null, Array.isArray(b.plan) ? JSON.stringify(b.plan.slice(0, 12)) : null, req.user!.uid]))[0];
    return { id: r.id };
  });
  app.patch('/api/companies/:id/goals/:gid', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const gid = Number((req.params as any).gid);
    const g = (await db.query<any>('SELECT * FROM goals WHERE id=$1 AND company_id=$2', [gid, c.id]))[0];
    if (!g) throw fail(404, 'Goal not found.');
    const b = req.body as any;
    await db.query('UPDATE goals SET target=$1, due_by=$2, note=$3, plan=$4, status=$5 WHERE id=$6', [b.target != null ? num(b.target, 'target') : g.target, b.dueBy === undefined ? g.due_by : isDate(b.dueBy) ? b.dueBy : null, b.note === undefined ? g.note : String(b.note ?? '').slice(0, 300), b.plan === undefined ? (g.plan ? JSON.stringify(g.plan) : null) : Array.isArray(b.plan) ? JSON.stringify(b.plan.slice(0, 12)) : null, ['active', 'done', 'dropped'].includes(b.status) ? b.status : g.status, gid]);
    return { ok: true };
  });

  app.get('/api/companies/:id/trace/ledger', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const q = req.query as any;
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) throw fail(404, 'No data yet.');
    return traceLedger(e.ix, str(q.name, 'name'), e.bundle.from, e.bundle.to, Math.max(0, Number(q.offset) || 0), Math.min(500, Number(q.limit) || 100));
  });
  app.get('/api/companies/:id/trace/item', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const q = req.query as any;
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) throw fail(404, 'No data yet.');
    return traceItem(e.ix, str(q.name, 'name'), e.bundle.from, e.bundle.to, Math.max(0, Number(q.offset) || 0), Math.min(500, Number(q.limit) || 100));
  });
  app.get('/api/companies/:id/trace/figure', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) throw fail(404, 'No data yet.');
    return traceFigure(e.ix, str((req.query as any).key, 'key') as FigureKey, e.bundle.from, e.bundle.to);
  });
  app.get('/api/companies/:id/trace/voucher', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const e = await getAnalysis(db, c);
    const v = e ? traceVoucher(e.ix, str((req.query as any).id, 'id')) : null;
    if (!v) throw fail(404, 'Voucher not found.');
    return v;
  });

  app.put('/api/companies/:id/classification', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const items = Array.isArray((req.body as any)?.items) ? (req.body as any).items : [(req.body as any)];
    for (const it of items) {
      let cls = typeof it.cls === 'string' ? it.cls : '';
      const tagsIn = Array.isArray(it.tags) ? it.tags.filter((t: unknown) => typeof t === 'string' && ['interest', 'noncash', 'tax', 'oneoff', 'ignore'].includes(t)) : null;
      const tags = tagsIn as CostTag[] | null;
      // the owner-facing review sends a bucket plus tags; older code paths still read one class, so derive it
      if (it.bucket === 'variable' || it.bucket === 'fixed') cls = toLegacyCls(it.bucket, Math.min(1, Math.max(0, Number(it.varShare ?? (it.bucket === 'variable' ? 1 : 0)))), tags ?? []);
      if (!it.reset && !['variable', 'fixed', 'semi', 'interest', 'depreciation', 'ignore'].includes(cls)) throw fail(400, 'Unknown class.');
      if (it.reset) await db.query('DELETE FROM cost_class WHERE company_id=$1 AND ledger=$2', [c.id, str(it.ledger, 'ledger')]);
      else await db.query('INSERT INTO cost_class (company_id, ledger, cls, var_share, tags, confirmed_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (company_id, ledger) DO UPDATE SET cls=EXCLUDED.cls, var_share=EXCLUDED.var_share, tags=EXCLUDED.tags, confirmed_by=EXCLUDED.confirmed_by, updated_at=now()', [c.id, str(it.ledger, 'ledger'), cls, cls === 'semi' ? Math.min(1, Math.max(0, Number(it.varShare ?? 0.5))) : null, tags ? JSON.stringify(tags) : null, req.user!.uid]);
    }
    await db.query('UPDATE companies SET data_version=data_version+1 WHERE id=$1', [c.id]);
    forget(c.id);
    refreshSnapshots(db, (await getCompany(db, c.id))!).catch(() => {});
    return { ok: true };
  });

  /* ── what-if ── */
  const simBase = async (c: CompanyRow) => {
    if (c.source === 'manual') {
      const m = await manualNow(c);
      if (!m.report) throw fail(400, 'Enter a valid period first.');
      return { base: baseFromReport(m.report), salesHistory: m.history.map((h) => h.salesMonthly) };
    }
    const e = await getAnalysis(db, c);
    if (!e) throw fail(400, 'No data yet.');
    return { base: baseFromOwner(e.bundle.report, e.bundle.owner, e.bundle.loan.principalPerMonth), salesHistory: e.bundle.ownerMonthly.sales };
  };
  const decisions = (b: any): Decision[] => (Array.isArray(b?.decisions) ? b.decisions : []).filter((d: any) => d && typeof d.type === 'string').slice(0, 12);
  const validDecision = (d: any) => {
    if (!d || typeof d.type !== 'string') return false;
    const n = (v: unknown, min: number, max: number) => { const x = Number(v); return Number.isFinite(x) && x >= min && x <= max; };
    const int = (v: unknown, min: number, max: number) => { const x = Number(v); return Number.isFinite(x) && Number.isInteger(x) && x >= min && x <= max; };
    const start = (d: any) => int(d.startMonth, 1, 12);
    switch (d.type) {
      case 'hire': return int(d.count, 1, 10000) && n(d.costPerMonth, 0, 1e12) && start(d);
      case 'loan': return n(d.amount, 1, 1e12) && n(d.ratePct, 0, 100) && int(d.tenureMonths, 1, 360) && start(d) && ['cash', 'capex'].includes(d.purpose);
      case 'earlyDiscount': return n(d.discountPct, 0, 100) && n(d.uptakePct, 0, 100) && int(d.daysAccelerated, 1, 180) && start(d);
      case 'price': return n(d.pricePct, -100, 100) && n(d.volumeLossPct, 0, 100) && start(d);
      case 'loseCustomer': return n(d.sharePct, 0, 100) && start(d);
      case 'capex': return n(d.amount, 1, 1e12) && int(d.lifeMonths, 1, 600) && start(d);
      case 'costCut': return n(d.pct, 0, 100) && ['fixed', 'variable'].includes(d.on) && start(d);
      case 'growth': return n(d.salesPct, -100, 1000) && start(d);
      case 'supplierCost': return n(d.pct, -100, 100) && start(d);
      case 'mix': return n(d.marginPts, -100, 100) && start(d);
      case 'stockCut': return n(d.amount, 1, 1e12) && int(d.months, 1, 12) && start(d);
      case 'repay': return n(d.amount, 1, 1e12) && start(d);
      default: return false;
    }
  };
  const validatedDecisions = (b: any): Decision[] => {
    const list = decisions(b);
    if (!list.every(validDecision)) throw fail(400, 'One or more decisions are invalid.');
    return list as Decision[];
  };
  app.post('/api/companies/:id/simulate', { preHandler: authUser }, async (req) => { const c = await companyFor(req); const { base } = await simBase(c); return simulate(base, validatedDecisions(req.body), 12); });
  app.post('/api/companies/:id/stress', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req); const { base, salesHistory } = await simBase(c);
    const b = req.body as any;
    const shock = Math.min(3, Math.max(0.2, Number(b?.shock) || 1));
    return stressTest(base, { sales: salesHistory }, { runs: 2000, shock, decisions: validatedDecisions(req.body) });
  });
  app.post('/api/companies/:id/goal', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req); const { base, salesHistory } = await simBase(c);
    const yoy = salesHistory.length >= 12 ? salesHistory.slice(-3).reduce((a, b) => a + b, 0) / Math.max(1, salesHistory.slice(0, 3).reduce((a, b) => a + b, 0)) - 1 : undefined;
    return planGoal(base, num((req.body as any)?.target, 'target'), { maxYoYGrowth: yoy });
  });

  /* ── budget ── */
  app.get('/api/companies/:id/budget', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    return db.query('SELECT month, key, amount FROM budgets WHERE company_id=$1 ORDER BY month, key', [c.id]);
  });
  app.put('/api/companies/:id/budget', { preHandler: authUser }, async (req) => {
    staff(req);
    const c = await companyFor(req);
    const lines: any[] = Array.isArray((req.body as any)?.lines) ? (req.body as any).lines : [];
    await db.tx(async (t) => {
      await t.query('DELETE FROM budgets WHERE company_id=$1', [c.id]);
      for (const l of lines.slice(0, 5000)) {
        if (!/^\d{4}-\d{2}$/.test(String(l.month))) continue;
        await t.query('INSERT INTO budgets (company_id, month, key, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (company_id, month, key) DO UPDATE SET amount=EXCLUDED.amount', [c.id, l.month, str(l.key, 'key'), num(l.amount, 'amount')]);
      }
    });
    return { ok: true };
  });
  app.get('/api/companies/:id/budget/variance', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const e = await getAnalysis(db, c);
    if (!e) throw fail(400, 'No data yet.');
    return budgetVsActual(e.ix, await loadBudgets(db, c.id), e.bundle.from, e.bundle.to);
  });

  /* ── manual entry ── */
  app.get('/api/companies/:id/manual-periods', { preHandler: authUser }, async (req) => { const c = await companyFor(req); return loadManualPeriods(db, c.id); });
  app.put('/api/companies/:id/manual-periods', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    if (c.source !== 'manual') throw fail(400, 'This company uses Tally.');
    const b = req.body as any;
    const periodEnd = b.periodEnd;
    if (!isDate(periodEnd)) throw fail(400, 'periodEnd must be YYYY-MM-DD');
    const months = Math.max(1, Math.min(36, Math.round(Number(b.months) || 1)));
    const inputs = b.inputs && typeof b.inputs === 'object' ? b.inputs : {};
    await db.query('INSERT INTO manual_periods (company_id, period_end, label, months, inputs) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (company_id, period_end) DO UPDATE SET label=EXCLUDED.label, months=EXCLUDED.months, inputs=EXCLUDED.inputs, updated_at=now()', [c.id, periodEnd, str(b.label ?? periodEnd, 'label', 60), months, JSON.stringify(inputs)]);
    await db.query('UPDATE companies SET data_version=data_version+1, last_sync_at=now() WHERE id=$1', [c.id]);
    forget(c.id);
    const m = await manualNow((await getCompany(db, c.id))!);
    await storeManualSnapshots(db, c, m.metricsHistory);
    return { ok: true };
  });
  app.delete('/api/companies/:id/manual-periods/:pid', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    await db.query('DELETE FROM manual_periods WHERE id=$1 AND company_id=$2', [Number((req.params as any).pid), c.id]);
    await db.query('UPDATE companies SET data_version=data_version+1 WHERE id=$1', [c.id]);
    forget(c.id);
    const m = await manualNow((await getCompany(db, c.id))!);
    await storeManualSnapshots(db, c, m.metricsHistory);
    return { ok: true };
  });

  /* ── history, benchmarks, alerts, actions ── */
  app.get('/api/companies/:id/history', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    return (await db.query<{ metrics: Metrics }>('SELECT metrics FROM metric_snapshots WHERE company_id=$1 ORDER BY period', [c.id])).map((r) => r.metrics);
  });
  app.get('/api/companies/:id/benchmarks', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const mine = (await db.query<{ metrics: Metrics }>('SELECT metrics FROM metric_snapshots WHERE company_id=$1 ORDER BY period DESC LIMIT 1', [c.id]))[0]?.metrics;
    if (!mine) return { available: false, reason: 'No history yet.', industry: c.industry, peers: 0 };
    const peers = (await db.query<{ metrics: Metrics }>(
      `SELECT DISTINCT ON (s.company_id) s.metrics FROM metric_snapshots s JOIN companies p ON p.id=s.company_id
       WHERE p.org_id=$1 AND p.industry=$2 AND p.id<>$3 ORDER BY s.company_id, s.period DESC`, [c.org_id, c.industry, c.id])).map((r) => r.metrics);
    const rows = benchmark(mine, peers);
    return rows ? { available: true, industry: c.industry, peers: peers.length, rows } : { available: false, reason: `Benchmarks appear once at least 5 other "${c.industry}" companies are on BizLens (currently ${peers.length}).`, industry: c.industry, peers: peers.length };
  });
  app.get('/api/companies/:id/alerts', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    return db.query('SELECT id, key, period, severity, title, detail, created_at, acknowledged FROM alerts WHERE company_id=$1 ORDER BY acknowledged, created_at DESC LIMIT 100', [c.id]);
  });
  app.post('/api/companies/:id/alerts/:aid/ack', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    await db.query('UPDATE alerts SET acknowledged=true WHERE id=$1 AND company_id=$2', [Number((req.params as any).aid), c.id]);
    return { ok: true };
  });
  const latestMetric = async (cid: number, key: string) => {
    const m = (await db.query<{ metrics: any }>('SELECT metrics FROM metric_snapshots WHERE company_id=$1 ORDER BY period DESC LIMIT 1', [cid]))[0]?.metrics;
    const v = m?.[key];
    return typeof v === 'number' ? v : null;
  };
  app.get('/api/companies/:id/actions', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const rows = await db.query<any>('SELECT * FROM actions WHERE company_id=$1 ORDER BY (status=\'open\') DESC, created_at DESC', [c.id]);
    const out = [];
    for (const a of rows) {
      const now = a.metric_key ? await latestMetric(c.id, a.metric_key) : null;
      const def = BENCH_METRICS.find((d) => d.key === a.metric_key);
      const after = a.status === 'done' && a.metric_after != null ? a.metric_after : now;
      let verdict: 'improved' | 'worsened' | 'unchanged' | 'unknown' = 'unknown';
      if (a.metric_before != null && after != null && def) {
        const d = (after - a.metric_before) * (def.higherIsBetter ? 1 : -1);
        const tol = Math.max(1e-6, Math.abs(a.metric_before) * 0.02);
        verdict = d > tol ? 'improved' : d < -tol ? 'worsened' : 'unchanged';
      }
      out.push({ ...a, metric_now: now, verdict });
    }
    return out;
  });
  app.post('/api/companies/:id/actions', { preHandler: authUser }, async (req) => {
    staff(req);
    const c = await companyFor(req);
    const b = req.body as any;
    const key = typeof b.metricKey === 'string' && BENCH_METRICS.some((m) => m.key === b.metricKey) ? b.metricKey : null;
    const before = key ? await latestMetric(c.id, key) : null;
    const a = (await db.query<{ id: number }>('INSERT INTO actions (company_id, finding_id, title, advice, owner, metric_key, metric_before, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [c.id, b.findingId ?? null, str(b.title, 'title'), b.advice ?? null, b.owner ?? null, key, before, req.user!.uid]))[0];
    return { id: a.id };
  });
  app.patch('/api/companies/:id/actions/:aid', { preHandler: authUser }, async (req) => {
    staff(req);
    const c = await companyFor(req);
    const status = str((req.body as any).status, 'status');
    if (!['open', 'done', 'dropped'].includes(status)) throw fail(400, 'Bad status.');
    const a = (await db.query<any>('SELECT * FROM actions WHERE id=$1 AND company_id=$2', [Number((req.params as any).aid), c.id]))[0];
    if (!a) throw fail(404, 'Action not found.');
    const after = status === 'done' && a.metric_key ? await latestMetric(c.id, a.metric_key) : null;
    await db.query('UPDATE actions SET status=$1, metric_after=$2, done_at=CASE WHEN $1=\'open\' THEN NULL ELSE now() END WHERE id=$3', [status, after, a.id]);
    return { ok: true };
  });

  /* ── agent download (signed-in users) ── */
  const agentDir = path.resolve(process.cwd(), 'dist/agent');
  let zipCache: { url: string; stamp: number; zip: Buffer } | null = null;       // one entry: the address is fixed, so the cache cannot grow
  const walk = (dir: string, base = ''): { name: string; data: Buffer }[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name), `${base}${d.name}/`) : [{ name: `${base}${d.name}`, data: fs.readFileSync(path.join(dir, d.name)) }]);
  app.get('/agent/bizlens-agent.zip', { preHandler: authUser }, async (req, reply) => {
    // the address goes into the agent, so it must be the public https one, never whatever Host header arrived
    const host = String(req.headers.host ?? '');
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
    const serverUrl = (process.env.PUBLIC_URL || (local ? `${req.protocol}://${host}` : '')).replace(/\/+$/, '');
    if (!serverUrl) throw fail(404, 'Set PUBLIC_URL (for example https://bizlens.example.com) on the server before downloading the agent.');
    if (!fs.existsSync(agentDir)) throw fail(404, 'Run npm run build:agent-zip on the server first.');
    const stamp = fs.statSync(agentDir).mtimeMs;
    if (!zipCache || zipCache.url !== serverUrl || zipCache.stamp !== stamp)
      zipCache = { url: serverUrl, stamp, zip: buildZip([...walk(agentDir), { name: 'defaults.json', data: Buffer.from(JSON.stringify({ serverUrl }, null, 2)) }]) };
    return reply.header('content-disposition', 'attachment; filename="bizlens-agent.zip"').type('application/zip').send(zipCache.zip);
  });

  /* ── web app (built by Vite) ── */
  const webDir = opts.webDir ?? path.resolve(process.cwd(), 'apps/web/dist');
  if (fs.existsSync(path.join(webDir, 'index.html'))) {
    const { default: fstatic } = await import('@fastify/static');
    await app.register(fstatic, { root: webDir, wildcard: false });
    app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found' });
      return reply.type('text/html').send(fs.readFileSync(path.join(webDir, 'index.html')));
    });
  }
  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
