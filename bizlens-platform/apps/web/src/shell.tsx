import { useState, type ReactNode } from 'react';
import { Building2, LogOut, MoreHorizontal, Users } from 'lucide-react';
import { setToken } from './api';

export interface NavItem { key: string; label: string; short?: string; href: string; icon: ReactNode; on?: boolean; dot?: boolean }

export function Shell({ nav, more, crumb, actions, me, children }: { nav?: NavItem[]; more?: NavItem[]; crumb?: ReactNode; actions?: ReactNode; me: any; children: ReactNode }) {
  const here = window.location.hash || '#/';
  const [sheet, setSheet] = useState(false);
  const moreOn = more?.some((m) => m.on);
  return <div className="shell">
    <aside className="side no-print">
      <div className="brand"><i>B</i>BizLens</div>
      <nav className="nav" aria-label="Main">
        <a href="#/" className={here === '#/' ? 'on' : ''}><Building2 className="lu" />All companies</a>
        {me.role === 'admin' && <a href="#/team" className={here === '#/team' ? 'on' : ''}><Users className="lu" />Team &amp; access</a>}
        {nav && <><div className="nav-sec">This business</div>{nav.map((n) => <a key={n.key} href={n.href} className={n.on ? 'on' : ''}>{n.icon}{n.label}{n.dot && <span className="dot" />}</a>)}</>}
        {more && <><div className="nav-sec">Plan &amp; check</div>{more.map((n) => <a key={n.key} href={n.href} className={n.on ? 'on' : ''}>{n.icon}{n.label}{n.dot && <span className="dot" />}</a>)}</>}
      </nav>
      <div className="me"><b>{me.name}</b>{me.org} · {me.role === 'client' ? 'owner' : me.role}
        <button className="link" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, color: 'var(--muted)' }} onClick={() => { setToken(null); window.dispatchEvent(new Event('bl-logout')); }}><LogOut className="lu" style={{ width: 14, height: 14 }} />Sign out</button>
      </div>
    </aside>
    <div className="mainwrap">
      <header className="topbar no-print"><div className="crumb">{crumb}</div><span className="grow" />{actions}</header>
      <main className="main" id="main">{children}</main>
    </div>
    {nav && <nav className="tabbar no-print" aria-label="Sections">
      {nav.slice(0, 4).map((n) => <a key={n.key} href={n.href} className={n.on ? 'on' : ''}>{n.icon}{n.short ?? n.label}</a>)}
      <button className={moreOn || sheet ? 'on' : ''} onClick={() => setSheet(!sheet)} aria-expanded={sheet}><MoreHorizontal className="lu" />More</button>
    </nav>}
    {sheet && nav && <div className="moresheet no-print" onClick={() => setSheet(false)}>
      {nav.slice(4).map((n) => <a key={n.key} href={n.href}>{n.label}</a>)}
      {more?.map((n) => <a key={n.key} href={n.href}>{n.label}</a>)}
      <a href="#/">All companies</a>
    </div>}
  </div>;
}
