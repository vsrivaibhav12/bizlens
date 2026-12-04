import { useMemo, type ComponentType } from 'react';
import { BarChart3, ClipboardCheck, FileText, Gauge, Home as HomeIcon, Landmark, Package, PenLine, ShieldCheck, Target, Users, Waypoints } from 'lucide-react';
import { api } from '../api';
import { Shell, type NavItem } from '../shell';
import { Notice, Spinner, TraceProvider, useLoad } from '../ui';
import { ago } from '../fmt';
import { Skeleton } from '../kit';
import type { Stories } from '../story';
import { Home } from '../tabs/Home';
import { ProfitCosts } from '../tabs/ProfitCosts';
import { Customers } from '../tabs/Customers';
import { ProductsStock } from '../tabs/ProductsStock';
import { CashOutlook } from '../tabs/CashOutlook';
import { Decisions } from '../tabs/Decisions';
import { Goals } from '../tabs/Goals';
import { DataTrust } from '../tabs/DataTrust';
import { ManualEntry } from '../tabs/ManualEntry';

export interface TabProps { c: any; a: any; story: Stories | null; range: { from?: string; to?: string }; staff: boolean; me: any; reload: () => void; hist?: any[] }
type Def = { key: string; label: string; short?: string; icon: JSX.Element; C: ComponentType<TabProps>; needsData?: boolean };
const ic = (I: any) => <I className="lu" />;

const PRIMARY: Def[] = [
  { key: 'home', label: 'How am I doing?', short: 'Home', icon: ic(HomeIcon), C: Home },
  { key: 'costs', label: 'Where does money go?', short: 'Money', icon: ic(BarChart3), C: ProfitCosts },
  { key: 'customers', label: 'Who pays me?', short: 'Customers', icon: ic(Users), C: Customers },
  { key: 'products', label: 'What sells?', short: 'Products', icon: ic(Package), C: ProductsStock },
  { key: 'cash', label: 'Will cash run short?', short: 'Cash', icon: ic(Waypoints), C: CashOutlook },
  { key: 'decisions', label: 'What if I…?', short: 'What if', icon: ic(Gauge), C: Decisions }
];
const SECONDARY: Def[] = [
  { key: 'goals', label: 'My goals', icon: ic(Target), C: Goals },
  { key: 'data', label: 'Data & trust', icon: ic(ShieldCheck), C: DataTrust, needsData: false }
];
const MANUAL_PRIMARY: Def[] = [
  { key: 'home', label: 'How am I doing?', short: 'Home', icon: ic(HomeIcon), C: Home },
  { key: 'manual', label: 'Enter figures', short: 'Figures', icon: ic(PenLine), C: ManualEntry, needsData: false },
  { key: 'decisions', label: 'What if I…?', short: 'What if', icon: ic(Gauge), C: Decisions }
];
const MANUAL_SECONDARY: Def[] = [{ key: 'data', label: 'Data & trust', icon: ic(ShieldCheck), C: DataTrust, needsData: false }];
/** Old addresses still land somewhere sensible. */
const ALIAS: Record<string, string> = { overview: 'home', pl: 'costs', classify: 'costs', leakage: 'costs', bs: 'customers', stock: 'products', bank: 'cash', bridge: 'cash', forecast: 'cash', sim: 'decisions', alerts: 'home', actions: 'goals', benchmarks: 'home' };

export function Workspace({ id, tab, me }: { id: number; tab: string; me: any }) {
  const staff = me.role !== 'client';
  const co = useLoad<any>(() => api(`/api/companies/${id}`), [id]);
  const an = useLoad<any>(() => api(`/api/companies/${id}/analysis`), [id]);
  const st = useLoad<any>(() => api(`/api/companies/${id}/story`), [id, co.data?.data_version, co.data?.last_sync_at]);
  const manual = co.data?.source === 'manual';
  const primary = manual ? MANUAL_PRIMARY : PRIMARY, secondary = manual ? MANUAL_SECONDARY : SECONDARY;
  const all = [...primary, ...secondary];
  const key = ALIAS[tab] ?? tab;
  const def = all.find((d) => d.key === key) ?? all[0];
  const reloadAll = () => { co.reload(); an.reload(); st.reload(); };
  const range = useMemo(() => ({}), []);
  const props = useMemo(() => ({ c: co.data, a: an.data, story: (st.data?.pages ?? null) as Stories | null, range, staff, me, reload: reloadAll }), [co.data, an.data, st.data, staff]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasData = !!an.data && !an.data.empty;
  const toItem = (d: Def): NavItem => ({ key: d.key, label: d.label, short: d.short, href: `#/c/${id}/${d.key}`, icon: d.icon, on: d.key === def.key });
  const nav = primary.map(toItem);
  const more: NavItem[] = [...secondary.map(toItem), ...(manual ? [] : [{ key: 'report', label: 'Business review', href: `#/c/${id}/report`, icon: ic(FileText) }])];
  const lastRejected = co.data?.syncs?.[0]?.status === 'rejected';
  if (lastRejected) more.forEach((m) => { if (m.key === 'data') m.dot = true; });
  const crumb = co.data ? <><b>{co.data.name}</b><span className="tag">{co.data.source === 'tally' ? 'Tally' : 'Typed in'}</span></> : <span className="muted">Loading…</span>;
  const actions = co.data?.source === 'tally' ? <span className="sub" title="When the last complete, verified sync was published">{co.data.last_sync_at ? `Books as of ${ago(co.data.last_sync_at)}` : 'Waiting for the first sync'}</span> : null;
  const body = () => {
    if (co.loading || an.loading) return <div className="stack24"><Skeleton h={90} /><Skeleton h={260} /><Skeleton h={180} /></div>;
    if (co.error) return <Notice tone="bad">{co.error}</Notice>;
    if (an.error) return <Notice tone="bad">{an.error}</Notice>;
    if (st.error && ['home', 'costs', 'customers', 'products', 'cash', 'decisions'].includes(def.key)) return <Notice tone="bad">The explanation for this page could not be loaded: {st.error}</Notice>;
    if (!hasData && def.needsData !== false && def.key !== 'home') return <NoData c={co.data} />;
    const C = def.C;
    return <C {...(props as TabProps)} />;
  };
  void ClipboardCheck; void Landmark;
  return <Shell nav={nav} more={more} crumb={crumb} actions={actions} me={me}>
    <TraceProvider companyId={id} range={range}>{body()}</TraceProvider>
  </Shell>;
}

export function NoData({ c }: { c: any }) {
  const rejected = c?.syncs?.find((s: any) => s.status === 'rejected');
  return <div className="empty2"><h3>{rejected ? 'The last read from Tally was not published' : 'No numbers yet'}</h3>
    <p>{rejected ? <>BizLens kept incomplete data out of your numbers rather than show something wrong. {rejected.note}</> : c?.source === 'tally' ? 'Connect the BizLens agent to your TallyPrime to read your books. Nothing is shown until a complete, verified read is available.' : 'Enter your figures to begin.'}</p>
    <a className="btn primary" href={`#/c/${c?.id}/data`}>{c?.source === 'tally' ? 'Open Data & Trust' : 'Enter figures'}</a></div>;
}
void Spinner;
