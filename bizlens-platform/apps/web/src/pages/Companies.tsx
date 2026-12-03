import { useState } from 'react';
import { api } from '../api';
import { ago } from '../fmt';
import { Badge, Card, Empty, Notice, Spinner, useLoad } from '../ui';

export const INDUSTRIES = ['Trading', 'Manufacturing', 'Services', 'Retail', 'Distribution', 'Construction', 'Healthcare', 'Education', 'Hospitality', 'Other'];

export function Companies({ me }: { me: any }) {
  const { data, loading, error, reload } = useLoad<any[]>(() => api('/api/companies'), []);
  const staff = me.role !== 'client';
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ name: '', industry: 'Trading', source: 'tally', tallyCompany: '' });
  const [err, setErr] = useState('');
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { const r = await api('/api/companies', { body: f }); window.location.hash = `#/c/${r.id}/${f.source === 'tally' ? 'data' : 'manual'}`; }
    catch (x: any) { setErr(x.message); }
  };
  return <div className="stack">
    <div className="page-h"><div className="grow"><h1>Companies</h1><div className="sub">Pick a company to see its analytics.</div></div>{staff && <button className="btn primary" onClick={() => setAdding(!adding)}>+ Add company</button>}</div>
    {adding && <Card title="New company"><form className="stack" onSubmit={create}>
      <div className="grid g3">
        <label className="f">Display name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
        <label className="f">Industry<select value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })}>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</select></label>
        <label className="f">Where do the numbers come from?<select value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}><option value="tally">TallyPrime (automatic)</option><option value="manual">I will type them in</option></select></label>
      </div>
      {f.source === 'tally' && <label className="f">Company name exactly as shown in TallyPrime<input value={f.tallyCompany} onChange={(e) => setF({ ...f, tallyCompany: e.target.value })} placeholder="e.g. Sharma Traders (P) Ltd" /></label>}
      {err && <Notice tone="bad">{err}</Notice>}
      <div className="row"><button className="btn primary">Create</button><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button></div>
    </form></Card>}
    {loading ? <Spinner /> : error ? <Notice tone="bad">{error}</Notice> : !data?.length ? <Card><Empty>{staff ? 'No companies yet. Add the first one.' : 'No company has been shared with you yet. Ask your advisor.'}</Empty></Card> :
      <div className="grid g3">{data.map((c) => <a key={c.id} href={`#/c/${c.id}/overview`} style={{ textDecoration: 'none', color: 'inherit' }}>
        <Card className="click co"><div className="row"><h3 className="grow">{c.name}</h3><Badge tone={c.source === 'tally' ? 'info' : ''}>{c.source === 'tally' ? 'Tally' : 'Manual'}</Badge></div>
          <div className="sub" style={{ marginTop: 6 }}>{c.industry} · {c.last_sync_at ? `updated ${ago(c.last_sync_at)}` : 'no data yet'}</div></Card></a>)}</div>}
    {staff && data && <button className="link no-print" onClick={reload}>Refresh</button>}
  </div>;
}
