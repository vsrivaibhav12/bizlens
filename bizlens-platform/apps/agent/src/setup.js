import { normalizeServerUrl } from './pairing.js';
export const hostAllowed = (host, port = 4318) => [`127.0.0.1:${port}`, `localhost:${port}`].includes(String(host));
const NO_TALLY = 'TallyPrime is not answering on port 9000. In TallyPrime, turn on the XML server on port 9000 and open your company, then retry.';

const PAGE = `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Connect BizLens</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;color:#1a2233}
h1{font-size:24px;font-weight:600}label{display:block;margin:14px 0 4px;font-weight:600}input[type=text]{width:100%;padding:9px;font:inherit;border:1px solid #b9c2d0;border-radius:6px;box-sizing:border-box}
.co{border:1px solid #d5dbe5;border-radius:8px;padding:12px;margin:10px 0}.co input[type=text]{width:9em;letter-spacing:.15em;text-transform:uppercase}
button{font:inherit;padding:10px 20px;border:0;border-radius:6px;background:#1f4fd8;color:#fff;cursor:pointer;margin-top:16px}
.ok{color:#117a3d}.bad{color:#b00020}.muted{color:#5d6b82;font-size:14px}</style>
<h1>Connect Tally to BizLens</h1>
<p class=muted>In BizLens, open Data and trust, then Connect Tally, and create a pairing code for each company. The agent only reads from Tally.</p>
<label for=srv>BizLens address</label><input type=text id=srv>
<div id=cos><p class=muted>Looking for companies in TallyPrime…</p></div>
<div id=have></div>
<label><input type=checkbox id=auto checked> Start with Windows</label>
<button id=go>Connect</button><div id=out></div>
<script>
const $=(i)=>document.getElementById(i), esc=(s)=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function state(){fetch('/setup/state').then(r=>r.json()).then(s=>{$('srv').value=s.serverUrl||'';
  $('have').innerHTML=s.companies.length?'<p class=muted>Already connected:</p>'+s.companies.map((n,i)=>'<div class=co>'+esc(n||'Tally company')+' <button data-rm='+i+' style="margin:0 0 0 8px;padding:4px 10px;background:#5d6b82">Remove</button></div>').join(''):'';
  document.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{await fetch('/setup/remove',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({tallyCompany:s.companies[b.dataset.rm]})});state()})})}
state();
function load(){fetch('/setup/tally').then(r=>r.json()).then(t=>{
  if(!t.ok){$('cos').innerHTML='<p class=bad>'+esc(t.message)+'</p><button id=retry>Retry</button>';$('retry').onclick=load;return}
  $('cos').innerHTML=t.companies.map((n,i)=>'<div class=co><label style="margin:0"><input type=checkbox data-i='+i+' checked> '+esc(n)+'</label> <span class=muted>Code</span> <input type=text maxlength=6 data-c='+i+'></div>').join('');
  $('cos').dataset.names=JSON.stringify(t.companies)})}
load();
$('go').onclick=async()=>{
  const names=JSON.parse($('cos').dataset.names||'[]');
  const items=names.map((n,i)=>({tallyCompany:n,tick:document.querySelector('[data-i="'+i+'"]').checked,code:document.querySelector('[data-c="'+i+'"]').value.trim()})).filter(x=>x.tick).map(({tallyCompany,code})=>({tallyCompany,code}));
  if(!items.length){$('out').innerHTML='<p class=bad>Tick at least one company.</p>';return}
  const r=await (await fetch('/setup/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({serverUrl:$('srv').value.trim(),items})})).json();
  $('out').innerHTML=r.results.map(x=>'<p class='+(x.ok?'ok':'bad')+'>'+esc(x.tallyCompany)+': '+(x.ok?'connected':esc(x.message))+'</p>').join('');
  if(r.results.some(x=>x.ok)){
    const a=await (await fetch('/setup/autostart',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({on:$('auto').checked})})).json();
    if(!a.ok)$('out').innerHTML+='<p class=bad>'+esc(a.message)+'</p>';
    $('out').innerHTML+='<p>Done. You can close this page. The agent keeps syncing in the background.</p>';state()}};
</script>`;

/** Browser setup for the agent. Everything is local: only this PC may talk to it. */
export function createSetupRoutes({ fetchCompanies, pair, save, config, startAutostart, onPaired = () => {}, port = 4318 }) {
  const send = (res, status, body) => {
    res.statusCode = status;
    res.setHeader('content-type', typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json');
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    let t = '';
    req.on('data', (c) => { t += c; if (t.length > 65536) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(t ? JSON.parse(t) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });

  const plain = (e, serverUrl) => {
    const m = String(e.message ?? e);
    return /fetch failed|aborted|timeout|ECONN|ENOTFOUND/i.test(m) ? `Cannot reach BizLens at ${serverUrl}. Check the address and the internet connection.` : m;
  };

  async function pairAll(body) {
    let serverUrl = '', addressError = null;
    try { serverUrl = normalizeServerUrl(body.serverUrl); } catch (e) { addressError = e; }
    const items = Array.isArray(body.items) ? body.items : [];
    const results = [], added = [];
    for (const it of items) {
      const tallyCompany = String(it?.tallyCompany ?? '');
      try {
        if (addressError) throw addressError;
        if (!/^[A-Za-z0-9]{6}$/.test(String(it?.code ?? '').trim())) throw new Error('Enter the 6 character code from BizLens.');
        const r = await pair(serverUrl, String(it.code).trim().toUpperCase(), tallyCompany);
        added.push({ tallyCompany, agentToken: r.token, companyId: r.companyId });
        results.push({ tallyCompany, ok: true });
      } catch (e) { results.push({ tallyCompany, ok: false, message: plain(e, serverUrl) }); }
    }
    if (added.length) {
      // companies paired to another server address would only ever fail, so they are not kept
      const sameServer = !config.serverUrl || config.serverUrl === serverUrl;
      const keep = !sameServer ? [] : (config.fileCompanies ?? []).filter((c) => !added.some((a) => a.tallyCompany === c.tallyCompany || (a.companyId != null && a.companyId === c.companyId)));
      try {
        save({ serverUrl, companies: [...keep, ...added] });
        onPaired();
      } catch {
        for (const r of results) if (r.ok) Object.assign(r, { ok: false, message: 'Paired, but this PC could not save the settings. Unzip the agent to a folder you can write to, create a new code in BizLens and try again.' });
      }
    }
    return { results };
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/setup')) return false;
    const origin = req.headers.origin;
    const originOk = !origin || [`127.0.0.1:${port}`, `localhost:${port}`].some((h) => origin === `http://${h}`);
    if (!hostAllowed(req.headers.host, port) || (req.method === 'POST' && !originOk)) { send(res, 403, { error: 'Not allowed' }); return true; }
    try {
      if (req.method === 'GET' && url.pathname === '/setup') send(res, 200, PAGE);
      else if (req.method === 'GET' && url.pathname === '/setup/state') send(res, 200, { serverUrl: config.serverUrl || '', companies: (config.fileCompanies ?? []).map((c) => c.tallyCompany) });
      else if (req.method === 'GET' && url.pathname === '/setup/tally') {
        try { send(res, 200, { ok: true, companies: await fetchCompanies() }); } catch { send(res, 200, { ok: false, message: NO_TALLY }); }
      } else if (req.method === 'POST' && url.pathname === '/setup/pair') send(res, 200, await pairAll(await readBody(req)));
      else if (req.method === 'POST' && url.pathname === '/setup/remove') {
        const name = String((await readBody(req)).tallyCompany ?? '');
        save({ companies: (config.fileCompanies ?? []).filter((c) => c.tallyCompany !== name) });
        onPaired();
        send(res, 200, { ok: true });
      } else if (req.method === 'POST' && url.pathname === '/setup/autostart') {
        const on = Boolean((await readBody(req)).on);
        try { await startAutostart(on); send(res, 200, { ok: true }); } catch { send(res, 200, { ok: false, message: 'Could not change Start with Windows on this PC. The agent still works: open BizLens Agent.cmd to start it.' }); }
      }
      else send(res, 404, { error: 'Not found' });
    } catch (e) { send(res, 400, { error: String(e.message ?? e) }); }
    return true;
  }
  return { handle: (req, res) => { handle(req, res); return String(req.url).startsWith('/setup'); } };
}
