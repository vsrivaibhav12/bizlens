import type { Books, Voucher, VoucherEntry } from '../src/types.ts';
import { addDays, rng } from '../src/util.ts';
import { BooksIndex, fyStartOf } from '../src/books.ts';

/** A deterministic 12-month trading business with known behaviours baked in. */
export function makeBooks(opts: { seed?: number; months?: number; startYear?: number; rentMultiplier?: number } = {}): Books {
  const r = rng(opts.seed ?? 11);
  const months = opts.months ?? 12;
  const y0 = opts.startYear ?? 2025;
  const from = `${y0}-04-01`;
  const lastMonthIdx = months - 1;
  const endY = y0 + Math.floor((3 + lastMonthIdx) / 12), endM = ((3 + lastMonthIdx) % 12) + 1;
  const to = addDays(`${endM === 12 ? endY + 1 : endY}-${String(endM === 12 ? 1 : endM + 1).padStart(2, '0')}-01`, -1);

  const groups = [
    ['Capital Account'], ['Current Assets'], ['Bank Accounts', 'Current Assets'], ['Cash-in-Hand', 'Current Assets'], ['Sundry Debtors', 'Current Assets'],
    ['Stock-in-Hand', 'Current Assets'], ['Current Liabilities'], ['Sundry Creditors', 'Current Liabilities'], ['Duties & Taxes', 'Current Liabilities'],
    ['Fixed Assets'], ['Secured Loans'], ['Sales Accounts'], ['Purchase Accounts'], ['Direct Expenses'], ['Indirect Expenses'], ['Indirect Incomes']
  ].map(([name, parent]) => ({ name, parent: parent ?? null }));

  const L: { name: string; parent: string; opening: number }[] = [];
  const led = (name: string, parent: string, opening = 0) => L.push({ name, parent, opening });
  led('HDFC Bank', 'Bank Accounts', 600000); led('Cash', 'Cash-in-Hand', 20000);
  const customers = ['Alpha Traders', 'Bravo Stores', 'Charlie Mart', 'Delta Retail'];
  customers.forEach((c) => led(c, 'Sundry Debtors', 0));
  led('Supplier One', 'Sundry Creditors', 0); led('Supplier Two', 'Sundry Creditors', 0);
  led('Stock-in-Hand', 'Stock-in-Hand', 180000);
  led('Computers', 'Fixed Assets', 300000);
  led('Term Loan - HDFC', 'Secured Loans', -1000000);
  led('GST Payable', 'Duties & Taxes', 0);
  led('Sales - Domestic', 'Sales Accounts'); led('Purchases - Goods', 'Purchase Accounts');
  ['Rent', 'Salary', 'Freight Outward', 'Sales Commission', 'Interest on Term Loan', 'Depreciation', 'Telephone Charges'].forEach((n) => led(n, 'Indirect Expenses'));
  led('Interest Received', 'Indirect Incomes');
  led('Owner Capital', 'Capital Account', 0);
  const bal = L.reduce((t, l) => t + l.opening, 0);
  L.find((l) => l.name === 'Owner Capital')!.opening = -bal;

  const vouchers: Voucher[] = [];
  let seq = 0;
  const mk = (date: string, type: string, baseType: Voucher['baseType'], party: string | null, entries: VoucherEntry[], inventory: Voucher['inventory'] = [], narration = ''): Voucher => {
    const v: Voucher = { id: `V${++seq}`, date, type, baseType, number: `${type.slice(0, 3).toUpperCase()}${seq}`, party, narration, cancelled: false, optional: false, entries, inventory };
    vouchers.push(v); return v;
  };
  const ym = (i: number) => { const t = 3 + i; const y = y0 + Math.floor(t / 12); const m = (t % 12) + 1; return `${y}-${String(m).padStart(2, '0')}`; };
  const shares = [0.4, 0.3, 0.2, 0.1];
  const delay = (ci: number, m: number) => [30, 35, 45, 40 + m * 5][ci]; // Delta Retail keeps getting slower

  for (let m = 0; m < months; m++) {
    const prefix = ym(m);
    const season = 1 + 0.2 * Math.sin((m / 12) * 2 * Math.PI);
    const monthSales = 1000000 * season * (1 + 0.01 * m);
    const price = 150 * (1 + 0.003 * m);
    // sales
    customers.forEach((c, ci) => {
      for (let k = 0; k < 2; k++) {
        const amount = Math.round((monthSales * shares[ci]) / 2);
        const day = k === 0 ? 8 : 22;
        const date = `${prefix}-${String(day).padStart(2, '0')}`;
        mk(date, 'Sales', 'sales', c, [{ ledger: c, amount }, { ledger: 'Sales - Domestic', amount: -amount }], [{ item: 'Widget', qty: Math.round((amount / price) * 100) / 100, rate: price, amount, unit: 'Nos' }]);
        const payDate = addDays(date, delay(ci, m));
        if (payDate <= to) mk(payDate, 'Receipt', 'receipt', c, [{ ledger: 'HDFC Bank', amount }, { ledger: c, amount: -amount }]);
      }
    });
    // purchases (Supplier One's rate creeps up 1.5% a month)
    const costBase = 80;
    for (const [si, s] of ['Supplier One', 'Supplier Two'].entries()) {
      const rateNow = costBase * (si === 0 ? 1 + 0.015 * m : 1.0);
      const spend = Math.round(monthSales * 0.5 * (si === 0 ? 0.6 : 0.4) * (1 + r() * 0.04));
      const date = `${prefix}-05`;
      mk(date, 'Purchase', 'purchase', s, [{ ledger: 'Purchases - Goods', amount: spend }, { ledger: s, amount: -spend }], [{ item: 'Widget', qty: Math.round((spend / rateNow) * 100) / 100, rate: rateNow, amount: spend, unit: 'Nos' }]);
      const payDate = addDays(date, 30);
      if (payDate <= to) mk(payDate, 'Payment', 'payment', s, [{ ledger: s, amount: spend }, { ledger: 'HDFC Bank', amount: -spend }]);
    }
    // fixed costs (paid from bank on the 5th) and variable costs
    const pay = (ledger: string, amount: number, day: number) => mk(`${prefix}-${String(day).padStart(2, '0')}`, 'Payment', 'payment', null, [{ ledger, amount: Math.round(amount) }, { ledger: 'HDFC Bank', amount: -Math.round(amount) }]);
    pay('Rent', 50000 * (opts.rentMultiplier ?? 1), 5); pay('Salary', 120000, 28); pay('Telephone Charges', 4000 + (r() < 0.5 ? 200 : -200), 10);
    pay('Freight Outward', monthSales * 0.03, 25); pay('Sales Commission', monthSales * 0.02, 26);
    pay('Interest on Term Loan', 10000, 5);
    mk(`${prefix}-05`, 'Payment', 'payment', null, [{ ledger: 'Term Loan - HDFC', amount: 20000 }, { ledger: 'HDFC Bank', amount: -20000 }]);
    // depreciation journal
    const d = addDays(`${prefix}-28`, 2);
    mk(d > to ? to : d, 'Journal', 'journal', null, [{ ledger: 'Depreciation', amount: 5000 }, { ledger: 'Computers', amount: -5000 }]);
  }
  // planted problems
  mk(`${ym(4)}-18`, 'Purchase', 'purchase', 'Supplier Two', [{ ledger: 'Purchases - Goods', amount: 123456 }, { ledger: 'Supplier Two', amount: -123456 }], [{ item: 'Widget', qty: 1000, rate: 123.456, amount: 123456, unit: 'Nos' }]);
  mk(`${ym(4)}-20`, 'Purchase', 'purchase', 'Supplier Two', [{ ledger: 'Purchases - Goods', amount: 123456 }, { ledger: 'Supplier Two', amount: -123456 }], [{ item: 'Widget', qty: 1000, rate: 123.456, amount: 123456, unit: 'Nos' }]); // duplicate
  mk(`${ym(8)}-30`, 'Journal', 'journal', null, [{ ledger: 'Telephone Charges', amount: 200000 }, { ledger: 'Supplier One', amount: -200000 }], [], 'Month-end adjustment');

  const books: Books = {
    company: 'Fixture Traders', from, to, asOf: to, groups, ledgers: L.map((l) => ({ ...l })), vouchers, pendingBills: [],
    stock: [
      { name: 'Widget', unit: 'Nos', openingQty: 1200, openingValue: 100000, closingQty: 1800, closingValue: 150000 },
      { name: 'Gadget', unit: 'Nos', openingQty: 400, openingValue: 80000, closingQty: 400, closingValue: 80000 }
    ]
  };
  // pending bills: unpaid receipts at the end (payDate > to) become open invoices
  const ix = new BooksIndex(books);
  void ix;
  const paid = new Map<string, number>();
  for (const v of vouchers) if (v.baseType === 'receipt') paid.set(v.party!, (paid.get(v.party!) ?? 0) + v.entries[0].amount);
  for (const c of customers) {
    const invs = vouchers.filter((v) => v.baseType === 'sales' && v.party === c).sort((a, b) => (a.date < b.date ? -1 : 1));
    let left = paid.get(c) ?? 0;
    for (const v of invs) {
      const amt = v.entries[0].amount;
      if (left >= amt - 0.5) { left -= amt; continue; }
      books.pendingBills.push({ ledger: c, ref: v.number, billDate: v.date, dueDate: addDays(v.date, 30), creditPeriodDays: 30, amount: amt - Math.max(0, left), isAdvance: false });
      left = 0;
    }
  }
  // Tally-reported closings for reconciliation (computed from the same vouchers; stock & P&L excluded by the engine)
  const fixIx = new BooksIndex(books);
  for (const l of books.ledgers) {
    const nominal = fixIx.isNominal(l.name);
    l.reportedClosing = nominal ? fixIx.movement(l.name, fyStartOf(to) > from ? fyStartOf(to) : from, to) : l.opening + fixIx.movement(l.name, from, to);
  }
  return books;
}
