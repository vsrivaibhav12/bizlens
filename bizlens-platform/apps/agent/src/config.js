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

/** Live settings object: TallyClient and the fetcher read from it when they are constructed. */
export const config = {};

export function configure(over = {}) {
  const f = { ...readFile(), ...over };
  const e = process.env;
  Object.assign(config, {
    serverUrl: String(e.BIZLENS_SERVER || f.serverUrl || '').replace(/\/+$/, ''),
    agentToken: e.BIZLENS_AGENT_TOKEN || f.agentToken || '',
    tallyUrl: String(e.TALLY_URL || f.tallyUrl || 'http://127.0.0.1:9000').replace(/\/+$/, ''),
    tallyCompany: e.TALLY_COMPANY || f.tallyCompany || '',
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
configure();
