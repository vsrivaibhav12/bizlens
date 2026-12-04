import { config } from './config.js';
import { createFetchContext, fetchResource } from './fetcher.js';
import { mapGroups, baseTypeResolver, mapLedgers, mapStock, mapPendingBills, mapVoucher } from './mapper.js';
import { addDays } from './util.js';

const uniqueByName = (rows) => [...new Map(rows.map((r) => [r.name, r])).values()];
const iso = (d) => d.toISOString().slice(0, 10);
export function fyStart(date) { const y = Number(date.slice(0, 4)); return date >= `${y}-04-01` ? `${y}-04-01` : `${y - 1}-04-01`; }

export function planWindow(today, years) {
  const s = fyStart(today);
  return { from: `${Number(s.slice(0, 4)) - Math.max(0, years)}-04-01`, to: today };
}

const rawApi = (...a) => api(...a);
/** JSON call to the BizLens server with the agent token; retries transient failures. */
export async function api(path, body, { method = body ? 'POST' : 'GET', token } = {}) {
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(config.serverUrl + path, {
        method, headers: { authorization: `Bearer ${token ?? config.companies[0]?.agentToken ?? ''}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000)
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (res.ok) return data;
      const err = new Error(data.error || data.message || `Server answered ${res.status}`);
      err.status = res.status;
      if (res.status < 500) throw err;           // 4xx will not get better by retrying
      last = err;
    } catch (e) {
      if (e.status && e.status < 500) throw e;
      last = e;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
  }
  throw last;
}

/**
 * One full sync: masters, balances, pending bills, then vouchers in chunks. Nothing is stored on this PC.
 * The server swaps the data in only when `end` arrives with ok:true, so a failure leaves the old books intact.
 */
export async function runSync(opts = {}) {
  const log = opts.log ?? (() => {});
  let last;
  for (let attempt = 1; attempt <= 2; attempt++) {
    last = await runPass({ ...opts, log });
    if (last.ok) return last;
    const retryable = last.reasons?.some((r) => r.code === 'source-changed');
    if (!retryable || attempt === 2) break;
    log('Tally changed while reading. Reading again.');
  }
  const err = new Error('Not published: ' + (last.reasons ?? []).map((r) => r.message).join(' '));
  err.reasons = last.reasons;
  throw err;
}

async function runPass({ company: co = config.companies[0], log = () => {}, today = iso(new Date()), mode = 'full' } = {}) {
  if (!co?.agentToken) throw new Error('This agent is not paired with BizLens yet.');
  const api = (path, body, o = {}) => rawApi(path, body, { ...o, token: co.agentToken });
  const poll = await api('/api/agent/poll');
  const company = co.tallyCompany || poll.tallyCompany;
  if (!company) throw new Error('No Tally company is set. Add "tallyCompany" to settings.json (the exact name shown in TallyPrime).');
  const { from, to } = planWindow(today, config.historyYears);
  const { syncId } = await api('/api/agent/sync/begin', { from, to, mode });
  // every kind is sent in modest batches so no single request nears the server's body limit
  const send = async (kind, rows, size = 400) => { for (let i = 0; i < rows.length; i += size) await api('/api/agent/sync/data', { syncId, kind, rows: rows.slice(i, i + size) }); };
  const ctx = createFetchContext();
  const note = [];
  try {
    log(`Reading ${company} from ${from} to ${to}`);
    const get = async (resource, extra = {}) => (await fetchResource(createFetchContext(), { resource, company, ...extra })).data;

    const groups = uniqueByName(mapGroups(await get('groups')));
    await send('groups', groups);
    const baseOf = baseTypeResolver(await get('voucherTypes').catch(() => []));
    const masters = await get('ledgers');
    const balances = await get('ledgerBalances', { from, to });
    const fyFrom = fyStart(to) > from ? fyStart(to) : from;
    const closings = fyFrom === from ? balances : await get('ledgerBalances', { from: fyFrom, to });
    const ledgers = uniqueByName(mapLedgers(masters, balances, closings));
    await send('ledgers', ledgers);
    const sentLedgers = ledgers.length;
    const stock = uniqueByName(mapStock(await get('stockItems', { from, to })));
    if (stock.length) await send('stockItems', stock);
    const bills = mapPendingBills(await get('pendingBills', { asOf: to }));
    if (bills.length) await send('pendingBills', bills);
    log(`Masters sent: ${groups.length} groups, ${ledgers.length} ledgers, ${stock.length} stock items, ${bills.length} open bills`);

    let batch = [], sent = 0, unidentified = 0;
    const seen = new Set();
    const flush = async () => { if (batch.length) { await send('vouchers', batch, batch.length); sent += batch.length; log(`Vouchers sent: ${sent}`); batch = []; } };
    const result = await fetchResource(ctx, { resource: 'vouchers', company, from, to }, {
      onRecord: async (v) => {
        const m = mapVoucher(v, baseOf);
        if (!m) { unidentified++; return; }
        if (seen.has(m.id)) return;
        seen.add(m.id);
        batch.push(m);
        if (batch.length >= config.chunkVouchers) await flush();
      }
    });
    await flush();

    const r = result.report;
    note.push(`${sent} vouchers`);
    if (r.tallyReportedCount !== null) note.push(`Tally reports ${r.tallyReportedCount}`);
    if (r.countMatch === false) note.push('WARNING: voucher count differs from Tally');
    if (r.sourceChangedDuringFetch) note.push('WARNING: Tally data changed while reading. A new sync is recommended');
    if (r.periodCovered?.gaps?.length) note.push(`WARNING: ${r.periodCovered.gaps.length} date gap(s) not read`);
    if (unidentified) note.push(`${unidentified} voucher(s) skipped (no id/date)`);
    const verification = {
      sentVouchers: sent, sentLedgers, tallyCount: r.tallyReportedCount, countMatch: r.countMatch,
      sourceChanged: r.sourceChangedDuringFetch, gaps: r.periodCovered?.gaps ?? [], unidentified, stockItems: stock.length, openBills: bills.length
    };
    const end = await api('/api/agent/sync/end', { syncId, ok: true, asOf: to, note: note.join('; '), verification });
    if (end.rejected) { log(`Not published: ${end.reasons.map((x) => x.message).join(' ')}`); return { ok: false, reasons: end.reasons }; }
    log(`Sync finished: ${note.join('; ')}`);
    return { ok: true, vouchers: sent, note: note.join('; ') };
  } catch (e) {
    await api('/api/agent/sync/end', { syncId, ok: false, note: String(e.message ?? e).slice(0, 400) }).catch(() => {});
    throw e;
  }
}
