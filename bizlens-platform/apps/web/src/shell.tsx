import type { ReactNode } from 'react';
import { Building2, LogOut, Users } from 'lucide-react';
import { setToken } from './api';

export interface NavItem { key: string; label: string; href: string; icon: ReactNode; dot?: boolean; on?: boolean }

export function Shell({ nav, navTitle, crumb, actions, me, children }: { nav?: NavItem[]; navTitle?: string; crumb?: ReactNode; actions?: ReactNode; me: any; children: ReactNode }) {
  const here = window.location.hash || '#/';
  return <div className="shell">
    <aside className="side no-print">
      <div className="brand"><i>B</i>BizLens</div>
      <nav className="nav">
        <a href="#/" className={here === '#/' ? 'on' : ''}><Building2 className="lu" />Companies</a>
        {me.role === 'admin' && <a href="#/team" className={here === '#/team' ? 'on' : ''}><Users className="lu" />Team &amp; access</a>}
        {nav && <>
          {navTitle && <div className="nav-group">{navTitle}</div>}
          {nav.map((n) => <a key={n.key} href={n.href} className={n.on ? 'on' : ''}>{n.icon}{n.label}{n.dot && <span className="dot" />}</a>)}
        </>}
      </nav>
      <div className="me"><b>{me.name}</b>{me.org} · {me.role}
        <button className="link" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, color: 'var(--muted)' }} onClick={() => { setToken(null); window.dispatchEvent(new Event('bl-logout')); }}><LogOut className="lu" style={{ width: 14, height: 14 }} />Sign out</button>
      </div>
    </aside>
    <div className="mainwrap">
      <header className="topbar no-print"><div className="crumb">{crumb}</div><span className="grow" />{actions}</header>
      <main className="main">{children}</main>
    </div>
  </div>;
}
