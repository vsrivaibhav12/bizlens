import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyseManual, baseFromReport, benchmark, BENCH_METRICS, budgetVsActual, planGoal, simulate, stressTest, traceFigure, traceLedger, traceVoucher,
  type Decision, type FigureKey, type Metrics, DEFAULT_THRESHOLDS
} from '@bizlens/engine';
import type { Db } from './db.ts';
import { hashPassword, hashToken, newAgentToken, signToken, verifyPassword, verifyToken, type TokenUser } from './auth.ts';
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

export async function buildApp(db: Db, opts: { webDir?: string } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 });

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
    const row = (await db.query<{ company_id: number; id: number }>('SELECT id, company_id FROM agent_tokens WHERE token_hash=$1', [hashToken(t)]))[0];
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
  const staff = (req: FastifyRequest) => { if (req.user!.role === 'client') throw fail(403, 'This action is for your advisor.'); };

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
    const syncs = await db.query('SELECT id, started_at, finished_at, status, mode, window_from, window_to, vouchers, note FROM sync_runs WHERE company_id=$1 ORDER BY id DESC LIMIT 5', [c.id]);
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
    staff(req);
    const c = await companyFor(req);
    if (c.source !== 'tally') throw fail(400, 'Only Tally companies use the agent.');
    const t = newAgentToken();
    await db.query('INSERT INTO agent_tokens (company_id, token_hash, label) VALUES ($1,$2,$3)', [c.id, hashToken(t), str((req.body as any)?.label ?? 'Office PC', 'label', 60)]);
    return { token: t, note: 'Copy this now — it is shown only once.' };
  });
  app.post('/api/companies/:id/sync-request', { preHandler: authUser }, async (req) => {
    staff(req);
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
        await chunked(4, (r) => [cid, String(r.name), r.parent ?? null, sid], 'INSERT INTO ledger_groups (company_id,name,parent,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET parent=EXCLUDED.parent, sync_id=EXCLUDED.sync_id');
        break;
      case 'ledgers':
        await chunked(8, (r) => [cid, String(r.name), String(r.parent ?? ''), Number(r.opening) || 0, r.reportedClosing == null ? null : Number(r.reportedClosing), r.gstin ?? null, r.creditPeriodDays ?? null, sid], 'INSERT INTO ledgers (company_id,name,parent,opening,reported_closing,gstin,credit_period,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET parent=EXCLUDED.parent, opening=EXCLUDED.opening, reported_closing=EXCLUDED.reported_closing, gstin=EXCLUDED.gstin, credit_period=EXCLUDED.credit_period, sync_id=EXCLUDED.sync_id');
        break;
      case 'vouchers':
        await chunked(13, (r) => [cid, String(r.id), String(r.date), String(r.type ?? ''), String(r.baseType ?? 'other'), r.number ?? '', r.party ?? null, r.narration ?? '', !!r.cancelled, !!r.optional, JSON.stringify(r.entries ?? []), JSON.stringify(r.inventory ?? []), sid], 'INSERT INTO vouchers (company_id,id,date,type,base_type,number,party,narration,cancelled,optional,entries,inventory,sync_id) VALUES', 'ON CONFLICT (company_id,id) DO UPDATE SET date=EXCLUDED.date,type=EXCLUDED.type,base_type=EXCLUDED.base_type,number=EXCLUDED.number,party=EXCLUDED.party,narration=EXCLUDED.narration,cancelled=EXCLUDED.cancelled,optional=EXCLUDED.optional,entries=EXCLUDED.entries,inventory=EXCLUDED.inventory,sync_id=EXCLUDED.sync_id');
        await db.query('UPDATE sync_runs SET vouchers=vouchers+$1 WHERE id=$2', [rows.length, sid]);
        break;
      case 'pendingBills':
        await chunked(9, (r) => [cid, String(r.ledger), String(r.ref ?? ''), r.billDate ?? null, r.dueDate ?? null, r.creditPeriodDays ?? null, Number(r.amount) || 0, !!r.isAdvance, sid], 'INSERT INTO pending_bills (company_id,ledger,ref,bill_date,due_date,credit_days,amount,is_advance,sync_id) VALUES', '');
        break;
      case 'stockItems':
        await chunked(8, (r) => [cid, String(r.name), r.unit ?? null, Number(r.openingQty) || 0, Number(r.openingValue) || 0, Number(r.closingQty) || 0, Number(r.closingValue) || 0, sid], 'INSERT INTO stock_items (company_id,name,unit,opening_qty,opening_value,closing_qty,closing_value,sync_id) VALUES', 'ON CONFLICT (company_id,name) DO UPDATE SET unit=EXCLUDED.unit,opening_qty=EXCLUDED.opening_qty,opening_value=EXCLUDED.opening_value,closing_qty=EXCLUDED.closing_qty,closing_value=EXCLUDED.closing_value,sync_id=EXCLUDED.sync_id');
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
      return { ok: true };
    }
    await db.tx(async (t) => {
      // masters & pending bills are replaced wholesale; vouchers only inside the synced window
      for (const tbl of ['ledger_groups', 'ledgers', 'stock_items', 'pending_bills']) await t.query(`DELETE FROM ${tbl} WHERE company_id=$1 AND (sync_id IS NULL OR sync_id<>$2)`, [cid, sid]);
      await t.query('DELETE FROM vouchers WHERE company_id=$1 AND date>=$2 AND date<=$3 AND (sync_id IS NULL OR sync_id<>$4)', [cid, s.window_from, s.window_to, sid]);
      const range = (await t.query<{ mn: string; mx: string }>('SELECT min(date) AS mn, max(date) AS mx FROM vouchers WHERE company_id=$1', [cid]))[0];
      const from = s.mode === 'full' ? s.window_from : (await t.query<{ books_from: string | null }>('SELECT books_from FROM companies WHERE id=$1', [cid]))[0].books_from ?? s.window_from;
      const to = s.window_to > (range?.mx ?? '') ? s.window_to : range?.mx ?? s.window_to;
      await t.query('UPDATE companies SET books_from=$1, books_to=$2, as_of=$3, last_sync_at=now(), data_version=data_version+1 WHERE id=$4', [from, to, typeof b.asOf === 'string' && isDate(b.asOf) ? b.asOf : to, cid]);
      await t.query("UPDATE sync_runs SET status='ok', finished_at=now(), note=$1 WHERE id=$2", [String(b.note ?? '').slice(0, 500), sid]);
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

  app.get('/api/companies/:id/trace/ledger', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req);
    const q = req.query as any;
    const e = await getAnalysis(db, c, rangeOf(req));
    if (!e) throw fail(404, 'No data yet.');
    return traceLedger(e.ix, str(q.name, 'name'), e.bundle.from, e.bundle.to, Math.max(0, Number(q.offset) || 0), Math.min(500, Number(q.limit) || 100));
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
    staff(req);
    const c = await companyFor(req);
    const items = Array.isArray((req.body as any)?.items) ? (req.body as any).items : [(req.body as any)];
    for (const it of items) {
      const cls = str(it.cls, 'cls');
      if (!['variable', 'fixed', 'semi', 'interest', 'depreciation', 'ignore'].includes(cls)) throw fail(400, 'Unknown class.');
      if (it.reset) await db.query('DELETE FROM cost_class WHERE company_id=$1 AND ledger=$2', [c.id, str(it.ledger, 'ledger')]);
      else await db.query('INSERT INTO cost_class (company_id, ledger, cls, var_share, confirmed_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (company_id, ledger) DO UPDATE SET cls=EXCLUDED.cls, var_share=EXCLUDED.var_share, confirmed_by=EXCLUDED.confirmed_by, updated_at=now()', [c.id, str(it.ledger, 'ledger'), cls, cls === 'semi' ? Math.min(1, Math.max(0, Number(it.varShare ?? 0.5))) : null, req.user!.uid]);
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
    const dep = e.bundle.classification.filter((x) => x.cls === 'depreciation').reduce((t, x) => t + e.ix.movement(x.ledger, e.bundle.from, e.bundle.to), 0);
    return { base: baseFromReport(e.bundle.report, dep), salesHistory: e.bundle.monthly.sales };
  };
  const decisions = (b: any): Decision[] => (Array.isArray(b?.decisions) ? b.decisions : []).filter((d: any) => d && typeof d.type === 'string').slice(0, 12);
  app.post('/api/companies/:id/simulate', { preHandler: authUser }, async (req) => { const c = await companyFor(req); const { base } = await simBase(c); return simulate(base, decisions(req.body), 12); });
  app.post('/api/companies/:id/stress', { preHandler: authUser }, async (req) => {
    const c = await companyFor(req); const { base, salesHistory } = await simBase(c);
    return stressTest(base, { sales: salesHistory }, { runs: 2000, shock: Math.min(3, Math.max(0.2, Number((req.body as any)?.shock) || 1)), decisions: decisions(req.body) });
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
    staff(req);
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
    staff(req);
    const c = await companyFor(req);
    await db.query('DELETE FROM manual_periods WHERE id=$1 AND company_id=$2', [Number((req.params as any).pid), c.id]);
    await db.query('UPDATE companies SET data_version=data_version+1 WHERE id=$1', [c.id]);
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
