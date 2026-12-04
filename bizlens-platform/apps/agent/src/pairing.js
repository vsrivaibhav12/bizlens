/** Turn whatever was typed into a clean server address: add the scheme, drop paths like /api. */
export function normalizeServerUrl(typed) {
  const t = String(typed ?? '').trim();
  if (!t) throw new Error('Enter the BizLens address.');
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `${/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(t) ? 'http' : 'https'}://${t}`;
  let u;
  try { u = new URL(withScheme); } catch { throw new Error('That does not look like an address. It should look like http://127.0.0.1:8080'); }
  if (!/^https?:$/.test(u.protocol) || !u.hostname || /\s/.test(t)) throw new Error('That does not look like an address. It should look like http://127.0.0.1:8080');
  return u.origin;
}

const cannotReach = (url) => new Error(`Cannot reach BizLens at ${url}. Check the address and the internet connection.`);

/** Swap a pairing code for an agent token, saying plainly what is wrong when it fails. */
export async function pairRequest(serverUrl, code, tallyCompany, doFetch = fetch) {
  const opts = (extra) => ({ signal: AbortSignal.timeout(20000), ...extra });
  let health;
  try { health = await doFetch(`${serverUrl}/api/health`, opts({})); } catch { throw cannotReach(serverUrl); }
  if (!health.ok) throw new Error(`The address ${serverUrl} answered, but it does not look like BizLens. Check the address.`);
  let res;
  try { res = await doFetch(`${serverUrl}/api/agent/pair`, opts({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, tallyCompany }) })); } catch { throw cannotReach(serverUrl); }
  const j = await res.json().catch(() => ({}));
  if (res.status === 404) throw new Error('This BizLens server is out of date and cannot pair yet. Update it, restart it, then create a new code.');
  if (!res.ok) throw new Error(j.error || `BizLens answered ${res.status}.`);
  return j;
}
