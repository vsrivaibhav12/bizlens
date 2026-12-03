import http from 'node:http';
import { config, configure, VERSION, SETTINGS_FILE } from './config.js';
import { api, runSync } from './sync.js';

configure();
const once = process.argv.includes('--once');
const state = { running: false, lastRun: null, lastResult: 'not run yet', lastError: null, log: [] };
const log = (m) => { const line = `${new Date().toLocaleTimeString()}  ${m}`; console.log(line); state.log.push(line); if (state.log.length > 60) state.log.shift(); };

function missing() {
  if (!config.serverUrl) return 'serverUrl';
  if (!config.agentToken) return 'agentToken';
  return null;
}

async function syncNow(reason) {
  if (state.running) return;
  state.running = true;
  log(`Sync started (${reason})`);
  try {
    const r = await runSync({ log });
    state.lastResult = `OK — ${r.note}`; state.lastError = null;
  } catch (e) {
    state.lastError = String(e.message ?? e); state.lastResult = 'failed';
    log(`Sync failed: ${state.lastError}`);
  } finally { state.running = false; state.lastRun = new Date().toISOString(); }
}

async function tick() {
  try {
    const p = await api('/api/agent/poll');
    const age = p.lastSyncAt ? (Date.now() - Date.parse(p.lastSyncAt)) / 60000 : Infinity;
    if (p.syncRequested) await syncNow('requested from BizLens');
    else if (age >= config.syncEveryMinutes) await syncNow('schedule');
  } catch (e) { state.lastError = `Cannot reach BizLens: ${e.message}`; }
}

console.log(`\nBizLens agent ${VERSION}  (read-only on TallyPrime; nothing is stored on this PC)`);
const m = missing();
if (m) {
  console.error(`\nMissing "${m}". Edit ${SETTINGS_FILE} (see settings.example.json), then start again.\n`);
  process.exit(1);
}
console.log(`BizLens server: ${config.serverUrl}\nTallyPrime:     ${config.tallyUrl}\n`);

if (once) {
  await syncNow('manual run');
  process.exit(state.lastError ? 1 : 0);
}

const port = Number(process.env.AGENT_PORT || 4318);
http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  res.end(`<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=10><title>BizLens agent</title>
<body style="font:15px system-ui;max-width:640px;margin:40px auto"><h2>BizLens agent ${VERSION}</h2>
<p><b>${state.running ? 'Syncing now…' : 'Idle'}</b> · last result: ${esc(state.lastResult)}${state.lastError ? `<br><span style="color:#b00">${esc(state.lastError)}</span>` : ''}</p>
<pre style="background:#f4f4f4;padding:10px;overflow:auto">${esc(state.log.join('\n') || 'No activity yet')}</pre></body>`);
}).listen(port, '127.0.0.1', () => console.log(`Status page: http://127.0.0.1:${port}\n`)).on('error', () => {});

await tick();
setInterval(tick, config.pollSeconds * 1000);
