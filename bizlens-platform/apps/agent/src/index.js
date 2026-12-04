import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, configure, saveSettings, VERSION, ROOT } from './config.js';
import { createFetchContext, fetchCompanies } from './fetcher.js';
import { createSetupRoutes, hostAllowed } from './setup.js';
import { createRunner } from './runner.js';

configure();
const once = process.argv.includes('--once');
const log = (m) => console.log(`${new Date().toLocaleTimeString()}  ${m}`);
const runner = createRunner({ log });

console.log(`\nBizLens agent ${VERSION}  (read-only on TallyPrime; nothing is stored on this PC)`);
const needsSetup = !config.serverUrl || !config.companies.length;
if (needsSetup && once) { console.error('Nothing is paired yet. Run the agent without --once to open the setup page.'); process.exit(1); }
if (!needsSetup) console.log(`BizLens server: ${config.serverUrl}\nTallyPrime:     ${config.tallyUrl}\n`);

if (once) {
  for (const co of config.companies) runner.run(co, 'manual run');
  await runner.idle();
  process.exit([...runner.states.values()].some((x) => x.lastError) ? 1 : 0);
}

const port = Number(process.env.AGENT_PORT || 4318);
const STARTUP = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'BizLens Agent.cmd');
const startAutostart = (on) => {
  if (on) fs.writeFileSync(STARTUP, `@echo off

start "" /min "${path.join(ROOT, 'BizLens Agent.cmd')}"

`);
  else fs.rmSync(STARTUP, { force: true });
};
const setup = createSetupRoutes({
  fetchCompanies: async () => (await fetchCompanies(createFetchContext())).data.map((c) => c.name),
  pair: async (serverUrl, code, tallyCompany) => {
    const res = await fetch(`${serverUrl}/api/agent/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, tallyCompany }), signal: AbortSignal.timeout(20000) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `BizLens answered ${res.status}`);
    return j;
  },
  save: saveSettings, config, startAutostart, onPaired: () => runner.tick(), port
});
http.createServer((req, res) => {
  if (setup.handle(req, res)) return;
  if (!hostAllowed(req.headers.host, port)) { res.statusCode = 403; res.end('Not allowed'); return; }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const rows = [...runner.states.values()].map((st) => `<h3>${esc(st.tallyCompany || 'Tally company')}</h3>
<p><b>${st.running ? 'Syncing now…' : 'Idle'}</b> · last result: ${esc(st.lastResult)}${st.lastError ? `<br><span style="color:#b00">${esc(st.lastError)}</span>` : ''}</p>
<pre style="background:#f4f4f4;padding:10px;overflow:auto">${esc(st.log.join('\n') || 'No activity yet')}</pre>`).join('');
  res.end(`<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=10><title>BizLens agent</title>
<body style="font:15px system-ui;max-width:640px;margin:40px auto"><h2>BizLens agent ${VERSION}</h2>${rows || '<p>Starting…</p>'}</body>`);
}).listen(port, '127.0.0.1', () => console.log(`Status page: http://127.0.0.1:${port}\n`)).on('error', (e) => {
  if (e.code !== 'EADDRINUSE') return;
  console.log(`BizLens agent is already running (status page: http://127.0.0.1:${port}). Nothing more to do.`);
  process.exit(0);
});

if (needsSetup) {
  console.log(`Setup page: http://127.0.0.1:${port}/setup`);
  if (process.platform === 'win32' && !process.env.BIZLENS_NO_BROWSER) spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${port}/setup`], { stdio: 'ignore', detached: true }).unref();
}
await runner.tick();
setInterval(() => runner.tick(), config.pollSeconds * 1000);
