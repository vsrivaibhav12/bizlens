import type { ReactNode } from 'react';
import { setToken } from './api';

export function Shell({ nav, me, children }: { nav: ReactNode; me: any; children: ReactNode }) {
  return <div className="shell">
    <aside className="side no-print">
      <div className="brand"><i />BizLens</div>
      <nav className="nav">
        <a href="#/">All companies</a>
        {me.role === 'admin' && <a href="#/team">Team &amp; access</a>}
        {nav}
      </nav>
      <div style={{ padding: '22px 10px 0', fontSize: 12.5, color: '#8f9bb0' }}>
        {me.name}<br />{me.org} · {me.role}<br />
        <button className="link" style={{ color: '#9fd1cb' }} onClick={() => { setToken(null); window.dispatchEvent(new Event('bl-logout')); }}>Sign out</button>
      </div>
    </aside>
    <main className="main">{children}</main>
  </div>;
}
