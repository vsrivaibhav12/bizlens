import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { api } from '../api';
import { Shell } from '../shell';
import { Badge, Notice, Spinner, TraceProvider, useLoad } from '../ui';
import { ago, dateLabel } from '../fmt';
import { Overview } from '../tabs/Overview';
import { PL } from '../tabs/PL';
import { BalanceSheet } from '../tabs/BalanceSheet';
import { Bridge } from '../tabs/Bridge';
import { Customers } from '../tabs/Customers';
import { Products } from '../tabs/Products';
import { Leakage } from '../tabs/Leakage';
import { Stock } from '../tabs/Stock';
import { Forecast } from '../tabs/Forecast';
import { Bank } from '../tabs/Bank';
import { Simulator } from '../tabs/Simulator';
import { Benchmarks } from '../tabs/Benchmarks';
import { Alerts } from '../tabs/Alerts';
import { Classify } from '../tabs/Classify';
import { DataTrust } from '../tabs/DataTrust';
import { ManualEntry } from '../tabs/ManualEntry';

export interface TabProps { c: any; a: any; range: { from?: string; to?: string }; staff: boolean; reload: () => void; present?: boolean }
type Def = { key: string; label: string; C: ComponentType<TabProps>; needsData?: boolean };

const TALLY: { group: string; items: Def[] }[] = [
  { group: 'Understand', items: [{ key: 'overview', label: 'Overview', C: Overview }, { key: 'pl', label: 'Profit & loss', C: PL }, { key: 'bs', label: 'Balance sheet', C: BalanceSheet }, { key: 'bridge', label: 'Where did profit go?', C: Bridge }] },
  { group: 'Customers & products', items: [{ key: 'customers', label: 'Customers', C: Customers }, { key: 'products', label: 'Products & prices', C: Products }, { key: 'leakage', label: 'Leakage finder', C: Leakage }, { key: 'stock', label: 'Stock ageing', C: Stock }] },
  { group: 'Look ahead', items: [{ key: 'forecast', label: 'Forecast & budget', C: Forecast }, { key: 'bank', label: 'Bank readiness', C: Bank }, { key: 'sim', label: 'What-if simulator', C: Simulator }] },
  { group: 'Act', items: [{ key: 'benchmarks', label: 'Peer benchmarks', C: Benchmarks }, { key: 'alerts', label: 'Alerts & actions', C: Alerts }] },
  { group: 'Set-up', items: [{ key: 'classify', label: 'Cost classification', C: Classify }, { key: 'data', label: 'Data & trust', C: DataTrust, needsData: false }] }
];
const MANUAL: { group: string; items: Def[] }[] = [
  { group: 'Understand', items: [{ key: 'overview', label: 'Overview', C: Overview }, { key: 'manual', label: 'Enter figures', C: ManualEntry, needsData: false }] },
  { group: 'Look ahead', items: [{ key: 'forecast', label: 'Trend & outlook', C: Forecast }, { key: 'sim', label: 'What-if simulator', C: Simulator }] },
  { group: 'Act', items: [{ key: 'benchmarks', label: 'Peer benchmarks', C: Benchmarks }, { key: 'alerts', label: 'Alerts & actions', C: Alerts }] }
];
const SLIDES = ['overview', 'bridge', 'customers', 'forecast', 'sim'];

export function Workspace({ id, tab, me }: { id: number; tab: string; me: any }) {
  const staff = me.role !== 'client';
  const co = useLoad<any>(() => api(`/api/companies/${id}`), [id]);
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const an = useLoad<any>(() => api(`/api/companies/${id}/analysis?${new URLSearchParams(range as any)}`), [id, range.from, range.to]);
  const [presenting, setPresenting] = useState(false);
  const [busy, setBusy] = useState(false);

  const groups = co.data?.source === 'manual' ? MANUAL : TALLY;
  const flat = groups.flatMap((g) => g.items);
  const def = flat.find((d) => d.key === tab) ?? flat[0];
  const reloadAll = () => { co.reload(); an.reload(); };
  const props = useMemo(() => ({ c: co.data, a: an.data, range, staff, reload: reloadAll }), [co.data, an.data, range, staff]); // eslint-disable-line react-hooks/exhaustive-deps

  const nav = <>
    <div style={{ padding: '14px 10px 2px', color: '#fff', fontWeight: 650 }}>{co.data?.name ?? '…'}</div>
    {groups.map((g) => <div key={g.group}><div className="nav-group">{g.group}</div>{g.items.map((i) => <a key={i.key} href={`#/c/${id}/${i.key}`} className={i.key === def.key ? 'on' : ''}>{i.label}</a>)}</div>)}
  </>;

  const syncNow = async () => { setBusy(true); try { await api(`/api/companies/${id}/sync-request`, { body: {} }); reloadAll(); } finally { setBusy(false); } };
  const hasData = an.data && !an.data.empty;
  const months: string[] = an.data?.monthly?.months ?? [];
  const body = () => {
    if (co.loading || an.loading) return <Spinner />;
    if (co.error) return <Notice tone="bad">{co.error}</Notice>;
    if (an.error) return <Notice tone="bad">{an.error}</Notice>;
    if (!hasData && def.needsData !== false && co.data.source === 'tally') return <div className="stack"><Notice tone="warn">No data has arrived from Tally yet. Follow the steps under <a href={`#/c/${id}/data`}>Data &amp; trust</a> to connect this company.</Notice></div>;
    const C = def.C;
    return <C {...(props as TabProps)} />;
  };

  return <Shell nav={nav} me={me}>
    <TraceProvider companyId={id} range={range}>
      <div className="top no-print">
        <div className="grow"><h1>{def.label}</h1>
          <div className="sub">{co.data && <>{co.data.name} · {co.data.industry}{co.data.last_sync_at ? ` · updated ${ago(co.data.last_sync_at)}` : ''}{hasData && an.data.from && <> · {dateLabel(an.data.from)} → {dateLabel(an.data.to)}</>}</>}</div></div>
        {co.data?.source === 'tally' && months.length > 1 && <div className="row gap8">
          <select aria-label="From month" value={range.from?.slice(0, 7) ?? ''} onChange={(e) => setRange({ ...range, from: e.target.value ? `${e.target.value}-01` : undefined })}><option value="">From start</option>{months.map((m) => <option key={m} value={m}>{m}</option>)}</select>
          <select aria-label="To month" value={range.to?.slice(0, 7) ?? ''} onChange={(e) => setRange({ ...range, to: e.target.value ? lastDay(e.target.value) : undefined })}><option value="">To latest</option>{months.map((m) => <option key={m} value={m}>{m}</option>)}</select>
        </div>}
        {co.data?.source === 'tally' && staff && <button className="btn" disabled={busy || co.data.sync_requested} onClick={syncNow}>{co.data.sync_requested ? 'Sync requested…' : 'Sync now'}</button>}
        {hasData && <button className="btn" onClick={() => setPresenting(true)}>Present</button>}
        {hasData && <a className="btn" href={`#/c/${id}/report${range.from || range.to ? `?${new URLSearchParams(range as any)}` : ''}`}>Report / PDF</a>}
      </div>
      {hasData && an.data.reconcile?.status === 'differences' && <div style={{ marginBottom: 14 }}><Notice tone="bad">Some ledger balances rebuilt from vouchers do not match Tally. Treat figures with care until this is resolved — see <a href={`#/c/${id}/data`}>Data &amp; trust</a>.</Notice></div>}
      {body()}
      {presenting && hasData && <Present flat={flat} props={props as TabProps} onClose={() => setPresenting(false)} name={co.data.name} />}
    </TraceProvider>
  </Shell>;
}

function lastDay(m: string) { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; }

function Present({ flat, props, onClose, name }: { flat: Def[]; props: TabProps; onClose: () => void; name: string }) {
  const slides = flat.filter((d) => SLIDES.includes(d.key));
  const [i, setI] = useState(0);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') setI((x) => Math.min(slides.length - 1, x + 1)); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [slides.length, onClose]);
  if (!slides.length) return null;
  const S = slides[i].C;
  return <div className="present">
    <header><b>{name}</b><span className="muted grow">{slides[i].label}  ·  {i + 1}/{slides.length}</span>
      <button className="btn" disabled={i === 0} onClick={() => setI(i - 1)}>← Back</button><button className="btn primary" disabled={i === slides.length - 1} onClick={() => setI(i + 1)}>Next →</button><button className="btn" onClick={onClose}>Exit</button></header>
    <div className="stage"><S {...props} present /></div>
  </div>;
}
export { Badge };
