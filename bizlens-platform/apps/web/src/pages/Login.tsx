import { useState } from 'react';
import { api, setToken } from '../api';
import { Notice } from '../ui';

export function Login({ onDone }: { onDone: (u: any) => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [f, setF] = useState({ name: '', orgName: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api(mode === 'in' ? '/api/auth/login' : '/api/auth/register', { body: mode === 'in' ? { email: f.email, password: f.password } : f });
      setToken(r.token); onDone(r.user);
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return <div className="login"><form className="card stack" onSubmit={go}>
    <div><h1>BizLens</h1><p className="sub">{mode === 'in' ? 'Sign in to see your numbers.' : 'Create your firm’s account (first sign-up only).'}</p></div>
    {mode === 'up' && <><label className="f">Your name<input value={f.name} onChange={set('name')} required /></label><label className="f">Firm / organisation<input value={f.orgName} onChange={set('orgName')} required /></label></>}
    <label className="f">Email<input type="email" value={f.email} onChange={set('email')} required autoComplete="username" /></label>
    <label className="f">Password<input type="password" value={f.password} onChange={set('password')} required minLength={mode === 'up' ? 8 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
    {err && <Notice tone="bad">{err}</Notice>}
    <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
    <button type="button" className="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>{mode === 'in' ? 'First time here? Set up the firm account' : 'I already have an account'}</button>
  </form></div>;
}
