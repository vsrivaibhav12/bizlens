import { createHash } from 'node:crypto';
import * as requests from './tally/requests.js';
import { TallyClient, TallyError } from './tally/client.js';
import { addDays, daysBetween, monthWindows, toIso } from './util.js';
import { config, VERSION } from './config.js';
import {
  translateCompany, translateMaster, translatePendingBill, translateVoucher, translateLedgerBalance,
  translateTrialBalanceRows, translateCensusRecord, voucherIdentity
} from './translator.js';

const MASTER_RESOURCE = {
  ledgers: { kind: 'ledger', record: 'LEDGER' },
  groups: { kind: 'group', record: 'GROUP' },
  stockItems: { kind: 'stockitem', record: 'STOCKITEM' },
  voucherTypes: { kind: 'voucherType', record: 'VOUCHERTYPE' }
};

export function createFetchContext({ onProgress = () => {}, isCancelled = () => false } = {}) {
  const client = new TallyClient();
  return {
    client,
    onProgress,
    isCancelled,
    vouchersPerWindow: config.vouchersPerWindow,
    profile: config.fetchProfile,
    report: {
      recordsReturned: 0,
      tallyReportedCount: null,
      countMatch: null,
      periodRequested: null,
      periodCovered: [],
      windowsFetched: { total: 0, split: 0, retried: 0 },
      duplicatesSeen: 0,
      sourceChangedDuringFetch: null,
      checksNotPossible: [],
      connectorVersion: VERSION,
      tallyVersion: null,
      fetchStarted: new Date().toISOString(),
      fetchEnded: null
    }
  };
}

function checkCancelled(ctx) {
  if (ctx.isCancelled()) {
    ctx.client.cancel();
    throw new TallyError('Request cancelled by the connected application.', 'cancelled');
  }
}

async function collect(ctx, requestXml, recordNames, translate) {
  const rows = [];
  const response = await ctx.client.request({
    requestXml,
    records: recordNames,
    onRecord: async (node) => { const row = translate(node); if (row !== null && row !== undefined) rows.push(row); },
    onStructural: () => {}
  });
  return { rows, response };
}

export async function fetchCompanies(ctx) {
  checkCancelled(ctx);
  const { rows, response } = await collect(ctx, requests.companyListRequest(), ['COMPANY'], translateCompany);
  ctx.report.recordsReturned = rows.length;
  ctx.report.checksNotPossible.push('Tally does not provide an independent company-list count.');
  ctx.report.fetchEnded = new Date().toISOString();
  return { schemaVersion: '1.0', data: rows, report: ctx.report };
}

export async function runQuickCheck(ctx) {
  checkCancelled(ctx);
  const { rows, response } = await collect(ctx, requests.companyListRequest(), ['COMPANY'], translateCompany);
  if (rows.length === 0) {
    return { ok: false, reason: 'no_company', message: 'Tally is responding, but no company is open in TallyPrime.', companies: 0, openCompanies: [], bytes: response.bytes };
  }
  // Keep only the small, non-accounting company context needed by the status window.
  // This remains transient in-memory health state; no company data is written to disk.
  const openCompanies = rows.map(({ name, startDate, endDate }) => ({ name, startDate, endDate }));
  return { ok: true, reason: 'healthy', message: 'Connector can communicate with Tally and translate its company response.', companies: rows.length, openCompanies, bytes: response.bytes };
}

async function censusWindow(ctx, from, to, counters, byDate, ids, successfulWindows) {
  checkCancelled(ctx);
  const request = requests.censusRequest({ company: ctx.company, from, to });
  try {
    const response = await ctx.client.request({
      requestXml: request,
      records: ['VOUCHER'],
      onRecord: (node) => {
        const row = translateCensusRecord(node);
        if (!row.date) return;
        counters.total++;
        byDate.set(row.date, (byDate.get(row.date) || 0) + 1);
        let key = row.tallyGuid && !/^0+$/.test(row.tallyGuid.replaceAll('-', '')) ? `g:${row.tallyGuid.toLowerCase()}`
          : row.tallyMasterId && row.tallyMasterId !== '0' ? `m:${row.tallyMasterId}`
          : row.voucherType && row.voucherNumber ? `c:${row.date}|${row.voucherType}|${row.voucherNumber}` : null;
        if (key) { if (ids.has(key)) counters.duplicates++; else ids.add(key); }
      }
    });
    counters.bytes += response.bytes;
    successfulWindows.push({ from, to });
  } catch (error) {
    if (error instanceof TallyError && error.retryableBySplitting && from < to) {
      counters.split++;
      const mid = addDays(from, Math.floor(daysBetween(from, to) / 2));
      await censusWindow(ctx, from, mid, counters, byDate, ids, successfulWindows);
      await censusWindow(ctx, addDays(mid, 1), to, counters, byDate, ids, successfulWindows);
      return;
    }
    throw error;
  }
}

function planWindows(dayCounts, from, to, target) {
  const windows = [];
  let current = null;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const count = dayCounts.get(day) || 0;
    if (!current) current = { from: day, to: day, count };
    else if (current.count + count > target && current.count > 0) {
      windows.push(current);
      current = { from: day, to: day, count };
    } else {
      current.to = day;
      current.count += count;
    }
  }
  if (current) windows.push(current);
  return windows;
}

async function ledgerFingerprint(ctx, from, to) {
  const rows = [];
  await ctx.client.request({
    requestXml: requests.ledgerBalanceRequest({ company: ctx.company, from, to }),
    records: ['LEDGER'],
    onRecord: (node) => {
      const row = translateLedgerBalance(node);
      rows.push([row.tallyGuid || null, row.tallyMasterId || null, row.name, row.openingBalance.amount, row.openingBalance.side, row.closingBalance.amount, row.closingBalance.side]);
    }
  });
  rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

async function profileProbe(ctx, day, count) {
  if (ctx.profile === 'full' || ctx.profile === 'lean') return ctx.profile;
  if (!day || count <= 0) return 'full';
  const grab = async (profile) => {
    const result = [];
    const response = await ctx.client.request({
      requestXml: requests.voucherRequest({ company: ctx.company, from: day, to: day }, profile),
      records: ['VOUCHER'],
      onRecord: (node) => result.push(translateVoucher(node))
    });
    return { result, bytes: response.bytes };
  };
  try {
    const full = await grab('full');
    const lean = await grab('lean');
    // Compare the translated fields that the connector exposes. This is a transport-profile
    // compatibility probe, not an accounting validation.
    const stable = (rows) => rows.map((v) => JSON.stringify(v)).sort();
    const a = stable(full.result), b = stable(lean.result);
    const same = a.length === b.length && a.every((v, i) => v === b[i]);
    return same && lean.bytes <= full.bytes * 0.7 ? 'lean' : 'full';
  } catch (error) {
    if (error.kind === 'cancelled') throw error;
    return 'full';
  }
}

function reportCoverage(successful, from, to) {
  const sorted = [...successful].sort((a, b) => a.from.localeCompare(b.from));
  const gaps = [];
  let cursor = from;
  for (const window of sorted) {
    if (window.from > cursor) gaps.push({ from: cursor, to: addDays(window.from, -1) });
    if (window.to >= cursor) cursor = addDays(window.to, 1);
  }
  if (cursor <= to) gaps.push({ from: cursor, to });
  return { windows: sorted, gaps };
}

async function fetchVoucherWindow(ctx, window, profile, counters, successfulWindows, seenIds, onRecord, attempt = 1) {
  checkCancelled(ctx);
  counters.windowsTotal++;
  try {
    const response = await ctx.client.request({
      requestXml: requests.voucherRequest({ company: ctx.company, from: window.from, to: window.to }, profile),
      records: ['VOUCHER'],
      onRecord: async (node) => {
        const row = translateVoucher(node);
        if (!row.date && !row.tallyGuid && !row.tallyMasterId && !row.voucherType && !row.voucherNumber) return;
        counters.voucherRecords++;
        const identity = voucherIdentity(row);
        if (identity) {
          if (seenIds.has(identity)) counters.duplicates++;
          else seenIds.add(identity);
        }
        if (onRecord) await onRecord(row);
      }
    });
    counters.bytes += response.bytes;
    successfulWindows.push({ from: window.from, to: window.to });
  } catch (error) {
    if (error.kind === 'cancelled') throw error;
    if (error instanceof TallyError && error.kind === 'unreachable' && attempt < 3) {
      counters.retried++;
      await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
      checkCancelled(ctx);
      return fetchVoucherWindow(ctx, window, profile, counters, successfulWindows, seenIds, onRecord, attempt + 1);
    }
    if (error instanceof TallyError && error.retryableBySplitting && window.from < window.to) {
      counters.split++;
      const mid = addDays(window.from, Math.floor(daysBetween(window.from, window.to) / 2));
      await fetchVoucherWindow(ctx, { from: window.from, to: mid }, profile, counters, successfulWindows, seenIds, onRecord);
      await fetchVoucherWindow(ctx, { from: addDays(mid, 1), to: window.to }, profile, counters, successfulWindows, seenIds, onRecord);
      return;
    }
    if (error instanceof TallyError && error.retryableBySplitting) {
      throw new TallyError(`Tally could not deliver even a one-day request for ${window.from}. ${error.message}`, error.kind, { cause: error });
    }
    throw error;
  }
}

function flattenVoucher(voucher, resource) {
  if (resource === 'postings') {
    return voucher.ledgerEntries.map((entry, index) => ({
      voucherGuid: voucher.tallyGuid,
      voucherMasterId: voucher.tallyMasterId,
      voucherDate: voucher.date,
      voucherType: voucher.voucherType,
      voucherNumber: voucher.voucherNumber,
      partyName: voucher.partyName,
      narration: voucher.narration,
      entryIndex: index,
      ...entry
    }));
  }
  if (resource === 'inventoryLines') {
    return voucher.inventoryLines.map((line, index) => ({
      voucherGuid: voucher.tallyGuid,
      voucherMasterId: voucher.tallyMasterId,
      voucherDate: voucher.date,
      voucherType: voucher.voucherType,
      voucherNumber: voucher.voucherNumber,
      partyName: voucher.partyName,
      lineIndex: index,
      ...line
    }));
  }
  if (resource === 'billWiseAllocations') {
    return voucher.ledgerEntries.flatMap((entry, entryIndex) => entry.billAllocations.map((allocation, allocationIndex) => ({
      voucherGuid: voucher.tallyGuid, voucherMasterId: voucher.tallyMasterId, voucherDate: voucher.date,
      voucherType: voucher.voucherType, voucherNumber: voucher.voucherNumber,
      ledgerName: entry.ledgerName, entryIndex, allocationIndex, ...allocation
    })));
  }
  if (resource === 'costCentreAllocations') {
    return voucher.ledgerEntries.flatMap((entry, entryIndex) => entry.costCentreAllocations.map((allocation, allocationIndex) => ({
      voucherGuid: voucher.tallyGuid, voucherMasterId: voucher.tallyMasterId, voucherDate: voucher.date,
      voucherType: voucher.voucherType, voucherNumber: voucher.voucherNumber,
      ledgerName: entry.ledgerName, entryIndex, allocationIndex, ...allocation
    })));
  }
  return [voucher];
}

function periodFromTo(body) {
  const from = toIso(body.from);
  const to = toIso(body.to);
  if (!from || !to || from > to) throw new TallyError('Provide a valid from and to date in YYYY-MM-DD format.', 'invalid_request');
  return { from, to };
}

export async function fetchResource(ctx, body, { onRecord = null } = {}) {
  const resource = String(body.resource || '');
  ctx.company = String(body.company || '').trim();
  if (!resource) throw new TallyError('The resource field is required.', 'invalid_request');
  if (!ctx.company && !['companies'].includes(resource)) throw new TallyError('The company field is required for this resource.', 'invalid_request');

  if (MASTER_RESOURCE[resource]) {
    const meta = MASTER_RESOURCE[resource];
    const requestXml = meta.kind === 'voucherType' ? requests.voucherTypeRequest(ctx.company) : requests.masterRequest(meta.kind, ctx.company, { from: toIso(body.from) || undefined, to: toIso(body.to) || undefined });
    const { rows } = await collect(ctx, requestXml, [meta.record], (node) => translateMaster(meta.kind, node));
    ctx.report.recordsReturned = rows.length;
    ctx.report.checksNotPossible.push(`Tally does not provide an independent count for ${resource}.`);
    ctx.report.fetchEnded = new Date().toISOString();
    return { schemaVersion: '1.0', data: rows, report: ctx.report };
  }

  if (resource === 'pendingBills') {
    // asOf defaults to today. The financial year starts on 1 April, which is where Tally starts counting bills.
    const to = toIso(body.asOf) || toIso(new Date().toISOString().slice(0, 10));
    const year = Number(to.slice(0, 4)) - (Number(to.slice(5, 7)) < 4 ? 1 : 0);
    const from = `${year}-04-01`;
    ctx.report.periodRequested = { from, to };
    const { rows } = await collect(ctx, requests.pendingBillsRequest({ company: ctx.company, from, to }), ['BILL'], translatePendingBill);
    ctx.report.recordsReturned = rows.length;
    ctx.report.periodCovered = [{ from, to }];
    ctx.report.checksNotPossible.push('Tally does not provide an independent count for pending bills.');
    ctx.report.fetchEnded = new Date().toISOString();
    return { schemaVersion: '1.0', data: rows, report: ctx.report };
  }

  if (resource === 'ledgerBalances') {
    const { from, to } = periodFromTo(body);
    ctx.report.periodRequested = { from, to };
    const { rows } = await collect(ctx, requests.ledgerBalanceRequest({ company: ctx.company, from, to }), ['LEDGER'], translateLedgerBalance);
    ctx.report.recordsReturned = rows.length;
    ctx.report.periodCovered = [{ from, to }];
    ctx.report.checksNotPossible.push('Tally does not provide an independent ledger-balance row count.');
    ctx.report.fetchEnded = new Date().toISOString();
    return { schemaVersion: '1.0', data: rows, report: ctx.report };
  }

  if (resource === 'trialBalance') {
    const { from, to } = periodFromTo(body);
    ctx.report.periodRequested = { from, to };
    const nodes = [];
    await ctx.client.request({
      requestXml: requests.trialBalanceRequest({ company: ctx.company, from, to }),
      records: ['DSPACCNAME', 'DSPACCINFO'],
      onRecord: (node) => nodes.push(node)
    });
    const rows = translateTrialBalanceRows(nodes);
    ctx.report.recordsReturned = rows.length;
    ctx.report.periodCovered = [{ from, to }];
    ctx.report.checksNotPossible.push('Tally does not provide an independent Trial Balance row count.');
    ctx.report.fetchEnded = new Date().toISOString();
    return { schemaVersion: '1.0', data: rows, report: ctx.report };
  }

  if (['vouchers', 'postings', 'inventoryLines', 'billWiseAllocations', 'costCentreAllocations'].includes(resource)) {
    const { from, to } = periodFromTo(body);
    ctx.report.periodRequested = { from, to };
    const censusCounters = { total: 0, duplicates: 0, split: 0, bytes: 0 };
    const dayCounts = new Map();
    const censusIds = new Set();
    const censusWindows = [];
    let censusAvailable = true;
    let startFingerprint = null;
    let endFingerprint = null;
    try {
      // Capture a beginning-of-fetch record count and balance fingerprint. Both are
      // mechanical source observations; no accounting conclusions are drawn.
      for (const window of monthWindows(from, to)) {
        await censusWindow(ctx, window.from, window.to, censusCounters, dayCounts, censusIds, censusWindows);
      }
      ctx.report.tallyReportedCount = censusCounters.total;
      startFingerprint = await ledgerFingerprint(ctx, from, to);
    } catch (error) {
      if (error.kind === 'cancelled') throw error;
      censusAvailable = false;
      ctx.report.tallyReportedCount = null;
      ctx.report.checksNotPossible.push(`Tally's independent voucher count could not be obtained: ${error.message}`);
    }

    const planned = censusAvailable ? planWindows(dayCounts, from, to, Math.max(1, Number(ctx.vouchersPerWindow || 1500))) : monthWindows(from, to);
    const nonZeroDay = [...dayCounts.entries()].filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1])[0] || null;
    const profile = await profileProbe(ctx, nonZeroDay?.[0], nonZeroDay?.[1] || 0);
    const counters = { windowsTotal: 0, split: censusCounters.split, retried: 0, voucherRecords: 0, returnedRecords: 0, duplicates: 0, bytes: censusCounters.bytes };
    const successful = [];
    const seenIds = new Set();
    for (const window of planned) {
      await fetchVoucherWindow(ctx, window, profile, counters, successful, seenIds, async (voucher) => {
        const rows = flattenVoucher(voucher, resource);
        counters.returnedRecords += rows.length;
        if (onRecord) {
          for (const row of rows) await onRecord(row);
        }
      });
    }

    if (censusAvailable) {
      try {
        const endCounters = { total: 0, duplicates: 0, split: 0, bytes: 0 };
        const endByDate = new Map();
        const endIds = new Set();
        const endWindows = [];
        for (const window of monthWindows(from, to)) {
          await censusWindow(ctx, window.from, window.to, endCounters, endByDate, endIds, endWindows);
        }
        endFingerprint = await ledgerFingerprint(ctx, from, to);
        ctx.report.sourceChangedDuringFetch = endCounters.total !== censusCounters.total || endFingerprint !== startFingerprint;
      } catch (error) {
        if (error.kind === 'cancelled') throw error;
        ctx.report.sourceChangedDuringFetch = null;
        ctx.report.checksNotPossible.push(`Tally's end-of-fetch source fingerprint could not be obtained: ${error.message}`);
      }
    } else {
      ctx.report.sourceChangedDuringFetch = null;
    }

    const coverage = reportCoverage(successful, from, to);
    ctx.report.periodCovered = { windows: coverage.windows, gaps: coverage.gaps };
    ctx.report.windowsFetched = { total: counters.windowsTotal, split: counters.split, retried: counters.retried };
    ctx.report.duplicatesSeen = counters.duplicates;
    ctx.report.recordsReturned = counters.returnedRecords;
    if (resource === 'vouchers') {
      ctx.report.countMatch = ctx.report.tallyReportedCount === null ? null : counters.voucherRecords === ctx.report.tallyReportedCount;
    } else {
      ctx.report.countMatch = null;
      ctx.report.checksNotPossible.push(`No independent Tally count is available for ${resource}; the source count refers to vouchers, not ${resource}.`);
    }
    ctx.report.fetchEnded = new Date().toISOString();
    return { schemaVersion: '1.0', report: ctx.report, profile };
  }

  throw new TallyError(`Unsupported resource: ${resource}`, 'unsupported');
}
