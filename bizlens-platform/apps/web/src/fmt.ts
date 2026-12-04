export const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Indian-style grouping: 12,34,567 */
export const grp = (n: number, d = 0) => n.toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Short rupee amount: ₹4.2 Cr, ₹3.5 L, ₹12,400 */
export function inr(n: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (!isNum(n)) return 'n/a';
  const a = Math.abs(n);
  const s = n < 0 ? '−' : opts.sign && n > 0 ? '+' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} L`;
  return `${s}₹${grp(Math.round(a))}`;
}
/** Exact rupees */
export const inrFull = (n: number | null | undefined) => (isNum(n) ? `${n < 0 ? '−' : ''}₹${grp(Math.round(Math.abs(n)))}` : 'n/a');
export const pct = (x: number | null | undefined, d = 1) => (isNum(x) ? `${(x * 100).toFixed(d)}%` : 'n/a');
export const num = (x: number | null | undefined, d = 1) => (isNum(x) ? x.toFixed(d) : 'n/a');
export const days = (x: number | null | undefined) => (isNum(x) ? `${Math.round(x)} d` : 'n/a');

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
export const dateLabel = (d: string | null | undefined) => (d ? `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : 'n/a');
export const ago = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

export const toneOf = (level: string | undefined) =>
  level === 'good' || level === 'strong' || level === 'green' ? 'good' : level === 'bad' || level === 'critical' || level === 'red' ? 'bad' : level === 'warn' || level === 'watch' || level === 'amber' ? 'warn' : 'neutral';

/** parse user typing like "12,50,000" */
export const parseNum = (s: string) => { const n = Number(String(s).replace(/,/g, '').trim()); return Number.isFinite(n) ? n : 0; };
export const typeInr = (s: string) => {
  const raw = s.replace(/[^\d.-]/g, '');
  if (raw === '' || raw === '-') return raw;
  const [i, d] = raw.split('.');
  const g = Number(i.replace('-', '') || 0).toLocaleString('en-IN');
  return `${raw.startsWith('-') ? '-' : ''}${g}${d !== undefined ? '.' + d : ''}`;
};
