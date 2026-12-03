import http from 'node:http';
import { config, configure, VERSION, SETTINGS_FILE } from './config.js';
import { createRunner } from './runner.js';

configure();
const once = process.argv.includes('--once');
const log = (m) => console.log(`${new Date().toLocaleTimeString()}  ${m}`);
const runner = createRunner({ log });

console.log(`\nBizLens agent ${VERSION}  (read-only on TallyPrime; nothing is stored on this PC)`);
if (!config.serverUrl || !config.companies.length) {
  console.error(`\nNothing is paired yet. Edit ${SETTINGS_FILE} (see settings.example.json), then start again.\n`);
  process.exit(1);
}
console.log(`BizLens server: ${config.serverUrl}\nTallyPrime:     ${config.tallyUrl}\n`);

if (once) {
  for (const co of config.companies) runner.run(co, 'manual run');
  await runner.idle();
  process.exit([...runner.states.values()].some((x) => x.lastError) ? 1 : 0);
}

const port = Number(process.env.AGENT_PORT || 4318);
http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  const esc = (x) => String(x).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const rows = [...runner.states.values()].map((st) => `<h3>${esc(st.tallyCompany || 'Tally company')}</h3>
<p><b>${st.running ? 'Syncing now…' : 'Idle'}</b> · last result: ${esc(st.lastResult)}${st.lastError ? `<br><span style="color:#b00">${esc(st.lastError)}</span>` : ''}</p>
<pre style="background:#f4f4f4;padding:10px;overflow:auto">${esc(st.log.join('\n') || 'No activity yet')}</pre>`).join('');
  res.end(`<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=10><title>BizLens agent</title>
<body style="font:15px system-ui;max-width:640px;margin:40px auto"><h2>BizLens agent ${VERSION}</h2>${rows || '<p>Starting…</p>'}</body>`);
}).listen(port, '127.0.0.1', () => console.log(`Status page: http://127.0.0.1:${port}\n`)).on('error', () => {});

await runner.tick();
setInterval(() => runner.tick(), config.pollSeconds * 1000);
