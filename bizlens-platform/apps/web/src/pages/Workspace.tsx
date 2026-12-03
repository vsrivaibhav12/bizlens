import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { BellRing, FileText, LayoutDashboard, PenLine, Presentation, RefreshCw, Scale, ShieldCheck, TrendingUp, Waypoints } from 'lucide-react';
import { api } from '../api';
import { Shell, type NavItem } from '../shell';
import { Notice, Spinner, TraceProvider, useLoad } from '../ui';
import { ago, dateLabel } from '../fmt';
import { Overview } from '../tabs/Overview';
import { PL } from '../tabs/PL';
import { BalanceSheet } from '../tabs/BalanceSheet';
import { CashOutlook } from '../tabs/CashOutlook';
import { ActionsPage } from '../tabs/ActionsPage';
import { Bridge } from '../tabs/Bridge';
import { Customers } from '../tabs/Customers';
import { Forecast } from '../tabs/Forecast';
import { Simulator } from '../tabs/Simulator';
import { DataTrust } from '../tabs/DataTrust';
import { ManualEntry } from '../tabs/ManualEntry';

export interface TabProps { c: any; a: any; range: { from?: string; to?: string }; staff: boolean; reload: () => void; present?: boolean; hist?: any[] }
type Def = { key: string; label: string; icon: JSX.Element; C: ComponentType<TabProps>; needsData?: boolean };
const ic = (I: any) => <I className="lu" />;

const TALLY: Def[] = [
  { key: 'overview', label: 'Overview', icon: ic(LayoutDashboard), C: Overview },
  { key: 'pl', label: 'Profit & loss', icon: ic(TrendingUp), C: PL },
  { key: 'bs', label: 'Balance sheet', icon: ic(Scale), C: BalanceSheet },
  { key: 'cash', label: 'Cash & outlook', icon: ic(Waypoints), C: CashOutlook },
  { key: 'actions', label: 'Actions & alerts', icon: ic(BellRing), C: ActionsPage },
  { key: 'data', label: 'Data & trust', icon: ic(ShieldCheck), C: DataTrust, needsData: false }
];
const MANUAL: Def[] = [
  { key: 'overview', label: 'Overview', icon: ic(LayoutDashboard), C: Overview },
  { key: 'manual', label: 'Enter figures', icon: ic(PenLine), C: ManualEntry, needsData: false },
  { key: 'cash', label: 'Trend & outlook', icon: ic(Waypoints), C: CashOutlook },
  { key: 'actions', label: 'Actions & alerts', icon: ic(BellRing), C: ActionsPage }
];
/** Old tab addresses still work: each now lives inside one of the pages above. */
const ALIAS: Record<string, string> = { bridge: 'cash', forecast: 'cash', sim: 'cash', customers: 'bs', stock: 'bs', bank: 'bs', products: 'pl', leakage: 'pl', classify: 'pl', alerts: 'actions', benchmarks: 'actions' };
const SLIDE_DEFS: { label: string; C: ComponentType<TabProps>; tally?: boolean }[] = [
  { label: 'Overview', C: Overview }, { label: 'Where did the profit go?', C: Bridge, tally: true }, { label: 'Customers', C: Customers, tally: true }, { label: 'Forecast', C: Forecast }, { label: 'What-if simulator', C: Simulator }
];

export function Workspace({ id, tab, me }: { id: number; tab: string; me: any }) {
  const staff = me.role !== 'client';
  const co = useLoad<any>(() => api(`/api/companies/${id}`), [id]);
  const [range, setRange] = useState<{ from?: string; to?: string }>({});
  const an = useLoad<any>(() => api(`/api/companies/${id}/analysis?${new URLSearchParams(range as any)}`), [id, range.from, range.to]);
  const hs = useLoad<any[]>(() => api(`/api/companies/${id}/history`), [id]);
  const [presenting, setPresenting] = useState(false);
  const [busy, setBusy] = useState(false);

  const defs = co.data?.source === 'manual' ? MANUAL : TALLY;
  const key = ALIAS[tab] ?? tab;
  const def = defs.find((d) => d.key === key) ?? defs[0];
  const reloadAll = () => { co.reload(); an.reload(); hs.reload(); };
  const props = useMemo(() => ({ c: co.data, a: an.data, range, staff, reload: reloadAll, hist: hs.data ?? [] }), [co.data, an.data, hs.data, range, staff]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasData = an.data && !an.data.empty;
  const months: string[] = an.data?.monthly?.months ?? [];
  const nav: NavItem[] = defs.map((d) => ({ key: d.key, label: d.label, href: `#/c/${id}/${d.key}`, icon: d.icon, on: d.key === def.key }));
  const syncNow = async () => { setBusy(true); try { await api(`/api/companies/${id}/sync-request`, { body: {} }); reloadAll(); } finally { setBusy(false); } };

  const body = () => {
    if (co.loading || an.loading) return <Spinner />;
    if (co.error) return <Notice tone="bad">{co.error}</Notice>;
    if (an.error) return <Notice tone="bad">{an.error}</Notice>;
    if (!hasData && def.needsData !== false && co.data.source === 'tally') return <div className="stack"><Notice tone="warn">No data has arrived from Tally yet. Follow the steps under <a href={`#/c/${id}/data`}>Data &amp; trust</a> to connect this company.</Notice></div>;
    const C = def.C;
    return <>
      {hasData && an.data.reconcile?.status === 'differences' && <div style={{ marginBottom: 14 }}><Notice tone="bad">Some ledger balances rebuilt from vouchers do not match Tally. Treat figures with care until this is resolved — see <a href={`#/c/${id}/data`}>Data &amp; trust</a>.</Notice></div>}
      <C {...(props as TabProps)} />
    </>;
  };

  const crumb = <>
    <a href="#/" style={{ color: 'var(--muted)' }}>Companies</a><span className="sep">/</span><b>{co.data?.name ?? '…'}</b>{co.data && <span className="tag">{co.data.source === 'tally' ? 'Tally' : 'Manual'}</span>}
  </>;
  const actions = <div className="row gap8">
    {co.data?.source === 'tally' && months.length > 1 && <>
      <select aria-label="From month" value={range.from?.slice(0, 7) ?? ''} onChange={(e) => setRange({ ...range, from: e.target.value ? `${e.target.value}-01` : undefined })}><option value="">From start</option>{months.map((m) => <option key={m} value={m}>{m}</option>)}</select>
      <select aria-label="To month" value={range.to?.slice(0, 7) ?? ''} onChange={(e) => setRange({ ...range, to: e.target.value ? lastDay(e.target.value) : undefined })}><option value="">To latest</option>{months.map((m) => <option key={m} value={m}>{m}</option>)}</select>
    </>}
    {co.data?.source === 'tally' && staff && <button className="btn" disabled={busy || co.data.sync_requested} onClick={syncNow}><RefreshCw className="lu" />{co.data.sync_requested ? 'Sync requested…' : 'Sync'}</button>}
    {hasData && <button className="btn" onClick={() => setPresenting(true)}><Presentation className="lu" />Present</button>}
    {hasData && <a className="btn primary" href={`#/c/${id}/report${range.from || range.to ? `?${new URLSearchParams(range as any)}` : ''}`}><FileText className="lu" />Report</a>}
  </div>;

  return <Shell nav={nav} navTitle={co.data?.name} crumb={crumb} actions={actions} me={me}>
    <TraceProvider companyId={id} range={range}>
      <div className="page-h"><div className="grow"><h1>{def.label}</h1>
        <div className="sub">{co.data && <>{co.data.industry}{co.data.last_sync_at ? ` · updated ${ago(co.data.last_sync_at)}` : ''}{hasData && an.data.from && <> · {dateLabel(an.data.from)} → {dateLabel(an.data.to)}</>}</>}</div></div></div>
      {body()}
      {presenting && hasData && <Present slides={SLIDE_DEFS.filter((s) => !s.tally || co.data.source === 'tally')} props={props as TabProps} onClose={() => setPresenting(false)} name={co.data.name} />}
    </TraceProvider>
  </Shell>;
}

function lastDay(m: string) { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; }

function Present({ slides, props, onClose, name }: { slides: { label: string; C: ComponentType<TabProps> }[]; props: TabProps; onClose: () => void; name: string }) {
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

