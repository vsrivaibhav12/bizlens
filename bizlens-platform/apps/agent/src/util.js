// Shared transport helpers: XML escaping, Tally date formatting and date-window arithmetic.

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function isoValid(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

export function toIso(value) {
  if (value === undefined || value === null) return null;
  const source = String(value).trim();
  let result = null;
  if (/^\d{8}$/.test(source)) {
    result = `${source.slice(0, 4)}-${source.slice(4, 6)}-${source.slice(6, 8)}`;
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(source)) {
    result = source;
  } else {
    const match = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-\s](\d{4})$/.exec(source);
    if (match) {
      const month = MON.findIndex((item) => item.toLowerCase() === match[2].toLowerCase());
      if (month >= 0) result = `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    }
  }
  return result && isoValid(result) ? result : null;
}

export const tallyCompact = (iso) => iso.replaceAll('-', '');
export const tallyDisplay = (iso) => `${Number(iso.slice(8, 10))}-${MON[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

export function addDays(iso, amount) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function monthWindows(from, to) {
  const windows = [];
  let current = from;
  while (current <= to) {
    const year = Number(current.slice(0, 4));
    const month = Number(current.slice(5, 7));
    const monthEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    windows.push({ from: current, to: monthEnd < to ? monthEnd : to });
    current = addDays(monthEnd, 1);
  }
  return windows;
}

export const yes = (value) => {
  const text = String(value ?? '').trim().toLowerCase();
  return text === 'yes' || text === 'y' || text === 'true' || text === '1';
};

export const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');
