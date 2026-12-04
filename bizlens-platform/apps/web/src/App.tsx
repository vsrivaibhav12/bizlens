import { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import { Shell } from './shell';
import { Spinner } from './ui';
import { Login } from './pages/Login';
import { Companies } from './pages/Companies';
import { Team } from './pages/Team';
import { Workspace } from './pages/Workspace';
import { Report } from './pages/Report';

const useHash = () => {
  const [h, set] = useState(window.location.hash || '#/');
  useEffect(() => { const f = () => set(window.location.hash || '#/'); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return h;
};

export function App() {
  const [me, setMe] = useState<any>(null);
  const [state, setState] = useState<'boot' | 'out' | 'in'>(getToken() ? 'boot' : 'out');
  const hash = useHash();

  useEffect(() => {
    const out = () => { setMe(null); setState('out'); };
    window.addEventListener('bl-logout', out);
    const boot = () => api('/api/me').then((m) => { setMe(m); setState('in'); }, () => { setToken(null); setState('out'); });
    if (getToken()) boot();
    else api('/api/auth/dev-login').then((r) => { setToken(r.token); boot(); }, () => setState('out'));
    return () => window.removeEventListener('bl-logout', out);
  }, []);

  if (state === 'boot') return <Spinner />;
  if (state === 'out') return <Login onDone={(user) => { api('/api/me').then((m) => { setMe(m); setState('in'); window.location.hash = '#/'; }); void user; }} />;

  const rp = /^#\/c\/(\d+)\/report(?:\?(.*))?$/.exec(hash);
  if (rp) return <Report key={hash} id={Number(rp[1])} query={new URLSearchParams(rp[2] ?? '')} me={me} />;
  const m = /^#\/c\/(\d+)(?:\/([\w-]+))?/.exec(hash);
  if (m) return <Workspace key={m[1]} id={Number(m[1])} tab={m[2] || 'overview'} me={me} />;
  return <Shell crumb={<b>{hash === "#/team" ? "Team & access" : "Companies"}</b>} me={me}>{hash === '#/team' && me.role === 'admin' ? <Team /> : <Companies me={me} />}</Shell>;
}
