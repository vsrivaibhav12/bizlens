import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION = '3.0.0';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SETTINGS_FILE = process.env.BIZLENS_AGENT_SETTINGS || path.join(ROOT, 'settings.json');

const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));

function readFile() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return {}; }
}

/** defaults.json sits next to the agent when it came from the BizLens download; it only pre-fills the server address. */
function readDefaults() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'defaults.json'), 'utf8')); } catch { return {}; }
}

/** Live settings object: TallyClient and the fetcher read from it when they are constructed. */
export const config = {};

export function configure(over = {}) {
  const f = { ...readFile(), ...over };
  const e = process.env;
  const agentToken = e.BIZLENS_AGENT_TOKEN || f.agentToken || '';
  const tallyCompany = e.TALLY_COMPANY || f.tallyCompany || '';
  // one agent, many companies; an old single-company settings file reads as a list of one
  const listed = Array.isArray(f.companies) ? f.companies.filter((c) => c && c.agentToken) : [];
  const companies = listed.length ? listed.map((c) => ({ tallyCompany: String(c.tallyCompany ?? ''), agentToken: String(c.agentToken), ...(c.companyId != null ? { companyId: c.companyId } : {}) }))
    : agentToken ? [{ tallyCompany, agentToken }] : [];
  // what settings.json itself holds: the setup page rewrites only this, never a token that came from the environment
  const fileCompanies = listed.length ? listed.map((c) => ({ tallyCompany: String(c.tallyCompany ?? ''), agentToken: String(c.agentToken), ...(c.companyId != null ? { companyId: c.companyId } : {}) }))
    : f.agentToken ? [{ tallyCompany: String(f.tallyCompany ?? ''), agentToken: String(f.agentToken) }] : [];
  Object.assign(config, {
    fileCompanies,
    serverUrl: String(e.BIZLENS_SERVER || f.serverUrl || readDefaults().serverUrl || '').replace(/\/+$/, ''),
    companies,
    agentToken,
    tallyUrl: String(e.TALLY_URL || f.tallyUrl || 'http://127.0.0.1:9000').replace(/\/+$/, ''),
    tallyCompany,
    historyYears: num(f.historyYears, 2),
    syncEveryMinutes: num(f.syncEveryMinutes, 360),
    pollSeconds: num(f.pollSeconds, 30),
    chunkVouchers: num(f.chunkVouchers, 250),
    idleTimeoutMs: num(f.idleTimeoutMs, 120000),
    totalTimeoutMs: num(f.totalTimeoutMs, 15 * 60 * 1000),
    vouchersPerWindow: num(f.vouchersPerWindow, 1500),
    maxResponseBytes: num(f.maxResponseBytes, 700 * 1024 * 1024),
    fetchProfile: f.fetchProfile || 'auto'
  });
  return config;
}

/** Merge a patch into settings.json (pretty JSON) and reload the live config. */
export function saveSettings(patch) {
  const next = { ...readFile(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2) + '\n');
  return configure();
}
configure();
