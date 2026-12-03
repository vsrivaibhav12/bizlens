// A fake TallyPrime that speaks the same XML. It holds a synthetic company, answers every request TallyBridge makes,
// and can inject realistic faults so the verification can be proven to catch them.
//   node tools/mock-tally.js [vouchers] [port]     -> run standalone (point TallyBridge at it for a dry run)
import http from 'node:http';
import { once } from 'node:events';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
let U = 100, DEC = 2;                                   // amount units per rupee, and decimals shown (set per company)
const money = (p) => (p / U).toFixed(DEC);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function parseDate(s) {
  s = s.trim();
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s);
  return m ? `${m[3]}-${String(MON.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export function buildBooks({ stockValuation = 0, vouchers = 2000, seed = 7, from = '2026-04-01', to = '2027-03-31', stock = false, heavyMonth = '2026-10', orders = false, plTransfer = false, sameName = false, decimals = 2 } = {}) {
  U = 10 ** decimals; DEC = decimals;
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const groups = [
    ['Capital Account', 'Primary', 0], ['Current Assets', 'Primary', 0], ['Bank Accounts', 'Current Assets', 0], ['Cash-in-Hand', 'Current Assets', 0],
    ['Sundry Debtors', 'Current Assets', 0], ['Current Liabilities', 'Primary', 0], ['Sundry Creditors', 'Current Liabilities', 0], ['Duties & Taxes', 'Current Liabilities', 0],
    ['Fixed Assets', 'Primary', 0], ['Sales Accounts', 'Primary', 1], ['Purchase Accounts', 'Primary', 1], ['Direct Expenses', 'Primary', 1],
    ['Indirect Expenses', 'Primary', 1], ['Indirect Incomes', 'Primary', 1], ['Suspense A/c', 'Primary', 0]
  ];
  if (stock) groups.push(['Stock-in-Hand', 'Current Assets', 0]);
  if (sameName) groups.push(['Travelling Expenses', 'Indirect Expenses', 1]);
  const ledgers = []; // {name,parent,open}
  const L = (name, parent, open = 0) => { ledgers.push({ name, parent, open }); return ledgers.length - 1; };
  const bank = [L('HDFC Bank', 'Bank Accounts', 500000 * U), L('SBI Bank', 'Bank Accounts', 250000 * U)];
  const cash = L('Cash', 'Cash-in-Hand', 50000 * U);
  const debtors = Array.from({ length: 60 }, (_, i) => L(`Customer ${i + 1} & Co`, 'Sundry Debtors', i % 3 === 0 ? (10000 + i * 100) * U * -1 : 0));
  const creditors = Array.from({ length: 40 }, (_, i) => L(`Supplier ${i + 1} (P) Ltd`, 'Sundry Creditors', i % 4 === 0 ? (8000 + i * 50) * U : 0));
  const sales = [L('Sales - Domestic', 'Sales Accounts'), L('Sales - Export', 'Sales Accounts'), L('Fees - Certification', 'Sales Accounts')];
  const purch = [L('Purchases - Goods', 'Purchase Accounts'), L('Purchases - Services', 'Purchase Accounts')];
  const exps = ['Rent', 'Salary', 'Telephone & Internet Charges', 'Electricity Charges', 'Software Charges', 'Travelling', 'Bank Charges', 'Professional Fees'].map((n) => L(n, 'Indirect Expenses'));
  if (sameName) exps.push(L('Travelling Expenses', 'Travelling Expenses'), L('Transport Charges-Nil', 'Travelling Expenses'));
  const income = [L('Interest Received', 'Indirect Incomes')];
  const gst = { inCGST: L('Input CGST', 'Duties & Taxes'), inSGST: L('Input SGST', 'Duties & Taxes'), outCGST: L('Output CGST', 'Duties & Taxes'), outSGST: L('Output SGST', 'Duties & Taxes') };
  const capital = [L('Partner - A', 'Capital Account'), L('Partner - B', 'Capital Account')];
  const fixed = [L('Computers', 'Fixed Assets', 120000 * U), L('Furniture', 'Fixed Assets', 60000 * U)];
  const stockLedger = stock ? L('Closing Stock', 'Stock-in-Hand', 0) : null;
  // opening balances must net to zero (P&L opening is zero): balance them through the partners' capital
  const openNet = ledgers.reduce((t, l) => t + (l.open > 0 ? -l.open : -l.open), 0); void openNet;
  // convention: debit negative. Assets debit (negative), liabilities credit (positive).
  for (const i of [...bank, cash, ...fixed]) ledgers[i].open = -Math.abs(ledgers[i].open);
  for (const i of creditors) ledgers[i].open = Math.abs(ledgers[i].open);
  let sumOpen = ledgers.reduce((t, l) => t + l.open, 0);
  ledgers[capital[0]].open = -Math.floor(sumOpen / 2); ledgers[capital[1]].open = -(sumOpen + ledgers[capital[0]].open);
  const pl = L('Profit & Loss A/c', 'Primary', 0);

  const startMs = Date.parse(`${from}T00:00:00Z`), days = Math.round((Date.parse(`${to}T00:00:00Z`) - startMs) / 86400000) + 1;
  const vs = [];
  const types = ['Sales', 'Purchase', 'Receipt', 'Payment', 'Journal', 'Contra', 'Certificate', 'Credit Note'];
  const counters = {};
  const heavyDays = []; for (let d = 0; d < days; d++) if (addDays(from, d).startsWith(heavyMonth)) heavyDays.push(d);
  for (let i = 0; i < vouchers; i++) {
    const day = r() < 0.3 && heavyDays.length ? pick(heavyDays) : Math.floor(r() * (days - 5));
    const date = addDays(from, day);
    const type = pick(types);
    counters[type] = (counters[type] || 0) + 1;
    const amt = Math.round((500 + r() * 90000) * U);
    let entries = [], invoice = false;
    const gstAmt = Math.round(amt * 0.09);
    if (type === 'Sales' || type === 'Certificate') {
      invoice = true; const d = pick(debtors); const s = type === 'Certificate' ? sales[2] : pick(sales.slice(0, 2));
      entries = [[d, -(amt + 2 * gstAmt)], [s, amt], [gst.outCGST, gstAmt], [gst.outSGST, gstAmt]];
    } else if (type === 'Purchase') {
      invoice = true; const c = pick(creditors); const p = pick(purch);
      entries = [[c, amt + 2 * gstAmt], [p, -amt], [gst.inCGST, -gstAmt], [gst.inSGST, -gstAmt]];
    } else if (type === 'Credit Note') {
      invoice = true; const d = pick(debtors);
      entries = [[d, amt], [sales[0], -amt]];
    } else if (type === 'Receipt') entries = [[pick(bank), -amt], [pick(debtors), amt]];
    else if (type === 'Payment') entries = r() < 0.5 ? [[pick(creditors), -amt], [pick(bank), amt]] : [[pick(exps), -amt], [cash, amt]];
    else if (type === 'Contra') entries = [[bank[0], -amt], [bank[1], amt]];
    else entries = [[pick(exps), -amt], [pick(exps.concat(income)), amt]].map((e, k) => (k === 1 && e[0] === entries[0]?.[0] ? [income[0], e[1]] : e));
    if (type === 'Journal' && r() < 0.3) { const a2 = Math.round(amt / 3); entries = [[pick(exps), -amt], [pick(exps), -a2], [pick(creditors), amt + a2]]; }
    vs.push({
      i, date, type, number: type === 'Sales' ? `INV${String(counters[type]).padStart(4, '0')}` : String(counters[type]), invoice, entries,
      party: invoice || type === 'Receipt' ? ledgers[entries[0][0]].name : null, cancelled: false, optional: false, stockStyle: false,
      guid: `0a0b0c0d-1111-2222-3333-444455556666-${(i + 1).toString(16).padStart(8, '0')}`, masterId: 1000 + i,
      narration: r() < 0.2 ? `Narration & note ${i}` : ''
    });
  }
  // a few cancelled, optional and month-end forecast journals
  for (let k = 0; k < vs.length; k += 400) { vs[k].cancelled = true; }
  for (let k = 5; k < vs.length; k += 650) { vs[k].optional = true; }
  if (orders) {   // order / delivery vouchers: they carry party + GST lines only and never post to the books
    for (let k = 0; k < Math.max(10, Math.round(vouchers * 0.08)); k++) {
      const amt = Math.round((1000 + r() * 50000) * U), d = pick(debtors), type = k % 3 === 0 ? 'Delivery Challan' : 'Sales Order';
      vs.push({ i: 500000 + k, date: addDays(from, Math.floor(r() * 300)), type, number: `${type === 'Sales Order' ? 'SO' : 'DC'}${k}`, invoice: true, entries: [[d, -(amt + Math.round(amt * 0.18))], [gst.outCGST, Math.round(amt * 0.09)]], party: ledgers[d].name, cancelled: false, optional: false, nonPosting: true, guid: `0a0b0c0d-9999-2222-3333-444455556666-${(k + 1).toString(16).padStart(8, '0')}`, masterId: 500000 + k, narration: '' });
    }
  }
  if (plTransfer) vs.push({ i: 700000, date: '2026-09-15', type: 'Journal', number: 'PLT1', invoice: false, entries: [[pl, -1500000 * U], [capital[0], 1500000 * U]], party: null, cancelled: false, optional: false, guid: '0a0b0c0d-8888-2222-3333-444455556666-00000001', masterId: 700000, narration: 'Transfer of surplus' });
  vs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
  if (stock) for (const v of vs) if (v.type === 'Sales' && v.i % 3 === 0) v.stockStyle = true;
  return { U, dec: decimals, stockValuation, stockIdx: stockLedger, company: 'Demo Traders (P) Ltd', from, to, groups, ledgers, vs, plIdx: pl, ledgerIdx: { gst, capital }, stock };
}

function movementUpTo(books, upTo, before) {
  const m = new Float64Array(books.ledgers.length);
  for (const v of books.vs) {
    if (v.cancelled || v.optional || v.nonPosting) continue;
    if (before ? v.date >= upTo : v.date > upTo) continue;
    for (const [li, a] of v.entries) m[li] += a;
  }
  return m;
}

const fyStartOf = (iso) => { const y = Number(iso.slice(0, 4)); return iso >= `${y}-04-01` ? `${y}-04-01` : `${y - 1}-04-01`; };
// What Tally reports for a period [from, to]. Income/expense ledgers start again each financial year and their profit moves
// into Profit & Loss; every other ledger just carries forward.
function balancesAt(books, from, to) {
  const fy = fyStartOf(from);
  const before = movementUpTo(books, from, true), upto = movementUpTo(books, to, false), prior = movementUpTo(books, fy, true);
  const nominal = new Set(books.groups.filter((g) => g[2]).map((g) => g[0]));
  let priorNom = 0, curNom = 0;
  books.ledgers.forEach((l, i) => { if (nominal.has(l.parent)) { priorNom += prior[i]; curNom += upto[i] - prior[i]; } });
  return books.ledgers.map((l, i) => {
    if (nominal.has(l.parent)) return { open: before[i] - prior[i], close: upto[i] - prior[i], tb: upto[i] - prior[i] };
    if (i === books.plIdx) return { open: before[i] + priorNom, close: upto[i] + priorNom + curNom + books.stockValuation, tb: upto[i] + priorNom };
    const val = i === books.stockIdx ? books.stockValuation : 0;
    return { open: l.open + before[i], close: l.open + upto[i] - val, tb: l.open + upto[i] };
  });
}

function bloat(n) { let s = ''; for (let i = 0; i < n; i++) s += `<TAG${i}/>`; return s; }

function entryXml(name, amt, bloatN, partyFlag = false) {
  return `<LEDGERNAME>${esc(name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${amt < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${partyFlag ? 'Yes' : 'No'}</ISPARTYLEDGER><AMOUNT>${money(amt)}</AMOUNT>${bloat(bloatN)}`;
}

function voucherXml(books, v, { mode, bloatN, opts }) {
  const lean = mode === 'lean';
  let entries = v.entries;
  let invAlloc = null;
  if (v.stockStyle) { invAlloc = entries.filter((e) => books.ledgers[e[0]].parent === 'Sales Accounts'); entries = entries.filter((e) => !invAlloc.includes(e)); }
  const broken = lean && opts.leanBroken && (opts.leanBroken === true || v.date >= opts.leanBroken);
  const cancelled = v.cancelled;
  let body = `<VOUCHER REMOTEID="${v.guid}" VCHKEY="${v.guid}:00000008" VCHTYPE="${esc(v.type)}" OBJVIEW="Accounting Voucher View">
<DATE TYPE="Date">${v.date.replaceAll('-', '')}</DATE><GUID>${v.guid}</GUID><NARRATION TYPE="String">${esc(v.narration)}</NARRATION>${lean ? '' : bloat(bloatN)}<VOUCHERTYPENAME>${esc(v.type)}</VOUCHERTYPENAME>${v.party ? `<PARTYLEDGERNAME TYPE="String">${esc(v.party)}</PARTYLEDGERNAME>` : ''}<VOUCHERNUMBER>${esc(v.number)}</VOUCHERNUMBER><REFERENCE TYPE="String"></REFERENCE><ISCANCELLED TYPE="Logical">${cancelled ? 'Yes' : 'No'}</ISCANCELLED><ISOPTIONAL TYPE="Logical">${v.optional ? 'Yes' : 'No'}</ISOPTIONAL><MASTERID TYPE="Number"> ${v.masterId}</MASTERID>`;
  if (mode !== 'census') {
    body += '<ALLINVENTORYENTRIES.LIST>' + (lean ? '' : '<STOCKITEMNAME></STOCKITEMNAME>') + '</ALLINVENTORYENTRIES.LIST>';
    if (v.stockStyle) body += `<ALLINVENTORYENTRIES.LIST><STOCKITEMNAME>Widget</STOCKITEMNAME><AMOUNT>${money(invAlloc.reduce((t, e) => t + e[1], 0))}</AMOUNT><BILLEDQTY> 10 Nos</BILLEDQTY><RATE>10.00/Nos</RATE>${invAlloc.map((e) => `<ACCOUNTINGALLOCATIONS.LIST>${entryXml(books.ledgers[e[0]].name, e[1], 0)}</ACCOUNTINGALLOCATIONS.LIST>`).join('')}</ALLINVENTORYENTRIES.LIST>`;
    const lines = cancelled ? [['', 0], ['', 0]] : entries.map((e) => [books.ledgers[e[0]].name, e[1]]);
    const row = (n, a, idx) => `<LEDGERNAME>${esc(n)}</LEDGERNAME>${cancelled ? '' : `<ISDEEMEDPOSITIVE>${a < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><ISPARTYLEDGER>${v.party && n === v.party ? 'Yes' : 'No'}</ISPARTYLEDGER>`}<AMOUNT>${broken && idx === 1 ? '' : money(a)}</AMOUNT>${v.party && n === v.party && v.invoice ? `<BILLALLOCATIONS.LIST><NAME>${esc(v.number)}</NAME><BILLTYPE>New Ref</BILLTYPE><AMOUNT>${money(a)}</AMOUNT></BILLALLOCATIONS.LIST>` : ''}${lean ? '' : bloat(bloatN)}`;
    body += lines.map(([n, a], idx) => `<ALLLEDGERENTRIES.LIST>${row(n, a, idx)}</ALLLEDGERENTRIES.LIST>`).join('');
    if (v.invoice && !lean) body += lines.map(([n, a], idx) => `<LEDGERENTRIES.LIST>${row(n, a, idx)}</LEDGERENTRIES.LIST>`).join('');
  }
  return body + '</VOUCHER>';
}

export async function startMock(options = {}) {
  const opts = { bloat: 40, port: 0, ...options };
  const books = opts.books || buildBooks(opts);
  const all = [books, ...(opts.extraBooks ?? [])];            // a Tally install can hold several companies
  U = books.U; DEC = books.dec;
  const log = []; let reqCount = 0;
  const state = { books, log, opts, extraAdded: false };

  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
    let body = ''; for await (const c of req) body += c;
    reqCount++;
    const id = (/<ID>([^<]*)<\/ID>/.exec(body) || [])[1] || '';
    const sv = (n) => { const m = new RegExp(`<${n}[^>]*>([^<]*)</${n}>`).exec(body); return m ? m[1] : null; };
    const company = sv('SVCURRENTCOMPANY') ? unesc(sv('SVCURRENTCOMPANY')) : null;
    const books = all.find((b) => b.company === company) ?? all[0];
    const from = sv('SVFROMDATE') ? parseDate(sv('SVFROMDATE')) : books.from;
    const to = sv('SVTODATE') ? parseDate(sv('SVTODATE')) : books.to;
    const entry = { n: reqCount, id, from, to, lean: !body.includes('AllLedgerEntries.*') };
    log.push(entry);
    if (opts.mutateAfter && reqCount === opts.mutateAfter && !state.extraAdded) {
      state.extraAdded = true;
      books.vs.push({ i: 999999, date: '2026-06-15', type: 'Payment', number: 'LATE1', invoice: false, entries: [[books.ledgers.findIndex((l) => l.name === 'Rent'), -1234 * U], [books.ledgers.findIndex((l) => l.name === 'Cash'), 1234 * U]], party: null, cancelled: false, optional: false, guid: 'late-voucher-0001', masterId: 999999, narration: '' });
      books.vs.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i));
    }
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    const write = async (s) => { if (!res.write(s)) await once(res, 'drain'); };
    const cmp = '<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DESC><CMPINFO><COMPANY>0</COMPANY><LEDGER>74</LEDGER><VOUCHER>17</VOUCHER></CMPINFO></DESC><DATA><COLLECTION>';
    try {
      if (id !== 'TB_Companies' && company && company !== books.company) { await write('<ENVELOPE><LINEERROR>Could not set \'SVCURRENTCOMPANY\' to \'' + esc(company) + '\'</LINEERROR></ENVELOPE>'); return res.end(); }
      if (id === 'TB_Companies') {
        const companyRows = opts.noCompanyOpen ? '' : all.map((b) => `<COMPANY NAME="${esc(b.company)}"><STARTINGFROM TYPE="Date">${b.from.replaceAll('-', '')}</STARTINGFROM><ENDINGAT TYPE="Date">${b.to.replaceAll('-', '')}</ENDINGAT></COMPANY>`).join('');
        await write(`${cmp}${companyRows}</COLLECTION></DATA></BODY></ENVELOPE>`);
      } else if (id === 'TB_Groups') {
        await write(cmp + books.groups.map(([n, p, rev]) => `<GROUP NAME="${esc(n)}"><PARENT TYPE="String">${p === 'Primary' ? '&#4; Primary' : esc(p)}</PARENT><ISREVENUE TYPE="Logical">${rev ? 'Yes' : 'No'}</ISREVENUE></GROUP>`).join('') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_Ledgers') {
        await write(cmp + [...books.ledgers].map((l) => `<LEDGER NAME="${esc(l.name)}" RESERVEDNAME=""><PARENT TYPE="String">${l.parent === 'Primary' ? '&#4; Primary' : esc(l.parent)}</PARENT><MAILINGNAME TYPE="String">${esc(l.name)}</MAILINGNAME><INCOMETAXNUMBER TYPE="String">${l.name === 'Cash' ? '' : 'AAAPA' + String(books.ledgers.indexOf(l)).padStart(4, '0') + 'A'}</INCOMETAXNUMBER><LANGUAGENAME.LIST><NAME.LIST TYPE="String"><NAME>${esc(l.name)}</NAME><NAME>${l.name === 'Cash' ? '' : 'AAAPA' + String(books.ledgers.indexOf(l)).padStart(4, '0') + 'A'}</NAME></NAME.LIST></LANGUAGENAME.LIST></LEDGER>`).join('') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_PendingBills') {
        const debtor = books.ledgers.find((l) => l.parent === 'Sundry Debtors') ?? books.ledgers[0];
        await write(cmp + [1, 2].map((n) => `<BILL NAME="INV${n}"><BILLDATE TYPE="Date">2026050${n}</BILLDATE><NAME TYPE="String">INV${n}</NAME><PARENT TYPE="String">${esc(debtor.name)}</PARENT><BILLCREDITPERIOD TYPE="Due Date" P="30 Days">30 Days</BILLCREDITPERIOD><ISADVANCE TYPE="Logical">No</ISADVANCE><CLOSINGBALANCE TYPE="Amount">-${n}180.00</CLOSINGBALANCE><OPENINGBALANCE TYPE="Amount">-${n}180.00</OPENINGBALANCE></BILL>`).join('') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_VoucherTypes') {
        if (opts.noVoucherTypes) { await write("<ENVELOPE><LINEERROR>Unknown Request, cannot be processed</LINEERROR></ENVELOPE>"); return res.end(); }
        const t = [['Sales', ''], ['Purchase', ''], ['Receipt', ''], ['Payment', ''], ['Journal', ''], ['Contra', ''], ['Credit Note', ''], ['Sales Order', ''], ['Delivery Note', ''], ['Certificate', 'Sales'], ['Delivery Challan', 'Delivery Note']];
        await write(cmp + t.map(([n, p]) => `<VOUCHERTYPE NAME="${esc(n)}"><PARENT TYPE="String">${esc(p)}</PARENT></VOUCHERTYPE>`).join('') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_StockItems') {
        await write(cmp + (books.stock ? '<STOCKITEM NAME="Widget"><PARENT>Primary</PARENT><BASEUNITS>Nos</BASEUNITS></STOCKITEM>' : '') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_LedgerClosingBalances') {
        const bal = balancesAt(books, opts.ignoreBalanceDates ? books.from : from, opts.ignoreBalanceDates ? books.to : to);
        await write(cmp + books.ledgers.map((l, i) => `<LEDGER NAME="${esc(l.name)}" RESERVEDNAME=""><PARENT TYPE="String">${l.parent === 'Primary' ? '&#4; Primary' : esc(l.parent)}</PARENT><CLOSINGBALANCE TYPE="Amount">${money(bal[i].close)}</CLOSINGBALANCE><OPENINGBALANCE TYPE="Amount">${money(bal[i].open)}</OPENINGBALANCE></LEDGER>`).join('') + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'TB_Census' || id === 'TB_Vouchers') {
        const lean = id === 'TB_Vouchers' && entry.lean;
        const mode = id === 'TB_Census' ? 'census' : lean ? 'lean' : 'full';
        if (id === 'TB_Vouchers' && opts.failIfDaysOver && (Date.parse(to) - Date.parse(from)) / 86400000 + 1 > opts.failIfDaysOver) {
          await write(cmp + '<VOUCHER REMOTEID="x" VCHKEY="y"><DATE>2026');
          res.destroy(); return;
        }
        if (id === 'TB_Vouchers' && opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
        await write(cmp);
        let buf = ''; let emitted = 0;
        const dropSet = id === 'TB_Vouchers' && opts.dropFromDetail ? new Set(opts.dropFromDetail) : null;
        for (const v of books.vs) {
          if (v.date < from || v.date > to) continue;
          if (dropSet?.has(v.i)) continue;
          let x = voucherXml(books, v, { mode, bloatN: opts.bloat, opts });
          if (id === 'TB_Vouchers' && opts.wrongDateInDetail === v.i) { const nd = addDays(v.date, 35).replaceAll('-', ''); x = x.replace(/<DATE TYPE="Date">\d{8}/, `<DATE TYPE="Date">${nd}`); }
          if (id === 'TB_Vouchers' && opts.corruptTinyInDetail === v.i) x = x.replace(/<AMOUNT>(-?)(\d+)\.?(\d*)<\/AMOUNT>/, (m, sg, a, b) => { const k = (Number(a + b) + 2).toString().padStart((a + b).length, '0'); const cut = k.length - b.length; return `<AMOUNT>${sg}${k.slice(0, cut)}${b.length ? '.' + k.slice(cut) : ''}</AMOUNT>`; });
          if (id === 'TB_Vouchers' && opts.corruptInDetail === v.i) x = x.replace(/<AMOUNT>(-?\d+)\.(\d\d)<\/AMOUNT>/, (m, a, b) => `<AMOUNT>${(Number(a) + 1)}.${b}</AMOUNT>`);
          buf += x; emitted++;
          if (id === 'TB_Vouchers' && opts.duplicateInDetail === v.i) { buf += x; emitted++; }
          if (buf.length > 65536) { await write(buf); buf = ''; }
        }
        await write(buf + '</COLLECTION></DATA></BODY></ENVELOPE>');
      } else if (id === 'Trial Balance') {
        const close = balancesAt(books, from, to).map((x) => x.tb);
        const plClose = close[books.plIdx];
        const kids = (g) => books.groups.filter((x) => x[1] === g).map((x) => x[0]);
        const sumUnder = (g) => { let dr = 0, cr = 0; const walk = (name) => { books.ledgers.forEach((l, i) => { if (l.parent === name) { if (close[i] < 0) dr += -close[i]; else cr += close[i]; } }); kids(name).forEach(walk); }; walk(g); return [dr, cr]; };
        const row = (name, dr, cr) => `<DSPACCNAME><DSPDISPNAME>${esc(name)}</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>${dr ? money(-dr) : ''}</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>${cr ? money(cr) : ''}</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>`;
        let out = '<ENVELOPE>';
        const emitGroup = (g) => {
          const [dr, cr] = sumUnder(g); out += row(g, dr, cr);
          kids(g).forEach(emitGroup);
          books.ledgers.forEach((l, i) => { if (l.parent === g && close[i] !== 0) out += row(l.name, close[i] < 0 ? -close[i] : 0, close[i] > 0 ? close[i] : 0); });
        };
        kids('Primary').forEach(emitGroup);
        if (plClose !== 0) out += row('Profit & Loss A/c', plClose < 0 ? -plClose : 0, plClose > 0 ? plClose : 0);
        if (books.stock) out += row('Opening Stock', 1000 * U, 0);
        await write(out + '</ENVELOPE>');
      } else {
        await write('<ENVELOPE><LINEERROR>Unknown Request, cannot be processed</LINEERROR></ENVELOPE>');
      }
      res.end();
    } catch { try { res.destroy(); } catch { /* ignore */ } }
  });
  await new Promise((r) => server.listen(opts.port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, port: server.address().port, books, log, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] || 2000), port = Number(process.argv[3] || 9000), bloat = Number(process.argv[4] ?? 40);
  const m = await startMock({ vouchers: n, port, bloat });
  console.log(`Fake Tally running at ${m.url} with ${n} vouchers for "${m.books.company}". Press Ctrl+C to stop.`);
}
