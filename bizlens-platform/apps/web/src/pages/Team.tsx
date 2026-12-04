import { useState } from 'react';
import { api } from '../api';
import { Card, Notice, Spinner, useLoad } from '../ui';

const ROLE: Record<string, string> = { admin: 'Admin', advisor: 'Manager', client: 'Team member' };

export function Team() {
  const users = useLoad<any[]>(() => api('/api/users'), []);
  const cos = useLoad<any[]>(() => api('/api/companies'), []);
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'client', companyIds: [] as number[] });
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    try { await api('/api/users', { body: f }); setMsg({ tone: 'good', text: `${f.name} can now sign in.` }); setF({ ...f, name: '', email: '', password: '', companyIds: [] }); users.reload(); }
    catch (x: any) { setMsg({ tone: 'bad', text: x.message }); }
  };
  return <div className="stack">
    <div className="top"><div><h1>Team &amp; access</h1><div className="sub">Admins see every company. Team members see only the companies you tick.</div></div></div>
    <Card title="People">{users.loading ? <Spinner /> : <table><thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead><tbody>{users.data?.map((u) => <tr key={u.id}><td>{u.name}</td><td>{u.email}</td><td>{ROLE[u.role] ?? u.role}</td></tr>)}</tbody></table>}</Card>
    <Card title="Add a person"><form className="stack" onSubmit={add}>
      <div className="grid g4">
        <label className="f">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></label>
        <label className="f">Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></label>
        <label className="f">Temporary password<input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required minLength={8} /></label>
        <label className="f">Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="client">Team member (view only)</option><option value="advisor">Manager</option><option value="admin">Admin</option></select></label>
      </div>
      {f.role === 'client' && <div><div className="sub">Companies this team member can see</div><div className="row wrap">{cos.data?.map((c) => <label key={c.id} className="row gap8"><input type="checkbox" checked={f.companyIds.includes(c.id)} onChange={(e) => setF({ ...f, companyIds: e.target.checked ? [...f.companyIds, c.id] : f.companyIds.filter((x) => x !== c.id) })} />{c.name}</label>)}</div></div>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><button className="btn primary">Add person</button></div>
    </form></Card>
  </div>;
}
