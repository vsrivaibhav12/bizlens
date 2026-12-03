// Every request TallyBridge sends. All are read-only "Export" requests.
// Date styles are kept exactly as proven against a live TallyPrime in v0.x:
//   collections -> 20260401      reports / balances -> 1-Apr-2026
import { esc, tallyCompact, tallyDisplay } from '../util.js';

const envelope = (type, id, vars, tdl = '') => `<ENVELOPE>
  <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>${type}</TYPE><ID>${esc(id)}</ID></HEADER>
  <BODY><DESC>
    <STATICVARIABLES>${vars}</STATICVARIABLES>${tdl ? `
    <TDL><TDLMESSAGE>${tdl}</TDLMESSAGE></TDL>` : ''}
  </DESC></BODY>
</ENVELOPE>`;

function vars({ company, from, to, style = 'compact', explode } = {}) {
  const fmt = style === 'display' ? tallyDisplay : tallyCompact;
  const v = [];
  if (company) v.push(`<SVCURRENTCOMPANY>${esc(company)}</SVCURRENTCOMPANY>`);
  if (from) v.push(`<SVFROMDATE TYPE="Date">${fmt(from)}</SVFROMDATE>`);
  if (to) v.push(`<SVTODATE TYPE="Date">${fmt(to)}</SVTODATE>`);
  if (explode !== undefined) v.push(`<EXPLODEFLAG>${explode ? 'Yes' : 'No'}</EXPLODEFLAG>`);
  v.push('<SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>');
  return v.join('\n');
}

const methods = (list) => list.map((m) => `<NATIVEMETHOD>${esc(m)}</NATIVEMETHOD>`).join('\n');
const fetches = (list) => list.map((m) => `<FETCH>${esc(m)}</FETCH>`).join('\n');

function collection(name, type, list, opts = {}) {
  return envelope('Collection', name, vars(opts), `
      <COLLECTION NAME="${esc(name)}" ISMODIFY="No">
        <TYPE>${esc(type)}</TYPE>
        ${methods(list)}
      </COLLECTION>`);
}

export const MASTER_FIELDS = {
  ledger: ['Name', 'MasterID', 'GUID', 'Parent', 'OpeningBalance', 'ClosingBalance', 'IsBillWiseOn', 'BillCreditPeriod', 'IsCostCentresOn', 'MailingName', 'LedStateName', 'CountryName', 'GSTRegistrationType', 'PartyGSTIN', 'Email', 'LedgerPhone', 'Pincode', 'IncomeTaxNumber', 'LanguageName.*'],
  group: ['Name', 'MasterID', 'GUID', 'Parent', 'IsRevenue', 'IsDeemedPositive', 'IsReserved'],
  stockitem: ['Name', 'MasterID', 'GUID', 'Parent', 'BaseUnits', 'OpeningBalance', 'OpeningValue', 'ClosingBalance', 'ClosingValue', 'IsBatchWiseOn', 'GSTApplicable']
};
const MASTER_TYPE = { ledger: 'Ledger', group: 'Group', stockitem: 'StockItem' };

export const voucherTypeRequest = (company) => collection('TB_VoucherTypes', 'VoucherType', ['Name', 'Parent'], { company });
export const companyListRequest = () => collection('TB_Companies', 'Company', ['Name', 'GUID', 'MasterID', 'StartingFrom', 'EndingAt']);
export const masterRequest = (kind, company, period = {}) => collection(`TB_${MASTER_TYPE[kind]}s`, MASTER_TYPE[kind], MASTER_FIELDS[kind], { company, from: period.from, to: period.to });

// Pending bills (open invoices and advances) as of `to`. Tally reports the balance as of the end date.
export const pendingBillsRequest = ({ company, from, to }) =>
  collection('TB_PendingBills', 'Bill', ['Name', 'Parent', 'BillDate', 'BillCreditPeriod', 'BillDueDate', 'IsAdvance', 'OpeningBalance', 'ClosingBalance'], { company, from, to });

// Ledger opening/closing balances for exactly the period requested (used twice: start and end of a run).
export const ledgerBalanceRequest = ({ company, from, to }) =>
  collection('TB_LedgerClosingBalances', 'Ledger', ['Name', 'MasterID', 'GUID', 'Parent', 'OpeningBalance', 'ClosingBalance', 'IsDeemedPositive'], { company, from, to, style: 'display' });

export const trialBalanceRequest = ({ company, from, to }) =>
  envelope('Data', 'Trial Balance', vars({ company, from, to, style: 'display', explode: true }));

const DATE_FILTER = '<SYSTEM TYPE="Formulae" NAME="TBVoucherDateFilter">$Date &gt;= ##SVFromDate AND $Date &lt;= ##SVToDate</SYSTEM>';

function voucherCollection(name, fetchList, { company, from, to }) {
  return envelope('Collection', name, vars({ company, from, to }), `
      <COLLECTION NAME="${esc(name)}" ISMODIFY="No" ISINITIALIZE="No">
        <TYPE>Voucher</TYPE>
        <FILTER>TBVoucherDateFilter</FILTER>
        ${fetches(fetchList)}
      </COLLECTION>
      ${DATE_FILTER}`);
}

// Light list of every voucher (identity only). Used to count what Tally holds and to size the windows.
export const censusRequest = (o) => voucherCollection('TB_Census',
  ['Date', 'MasterID', 'GUID', 'VoucherTypeName', 'VoucherNumber', 'IsCancelled', 'IsOptional'], o);

const HEADER_FIELDS = ['Date', 'MasterID', 'GUID', 'RemoteID', 'VchKey', 'VoucherTypeName', 'VoucherNumber',
  'PartyLedgerName', 'Amount', 'Reference', 'Narration', 'IsCancelled', 'IsOptional'];

// FULL: the request proven in v0.x. Pulls every field of every entry (slow, ~16 KB per voucher, mostly empty tags).
export const FETCH_FULL = [...HEADER_FIELDS, 'AllLedgerEntries.*', 'AllInventoryEntries.*'];
// LEAN: only what accounting needs. It is used ONLY if it is proven identical to FULL on a sample (see profile probe).
export const FETCH_LEAN = [...HEADER_FIELDS,
  'AllLedgerEntries.LedgerName', 'AllLedgerEntries.Amount', 'AllLedgerEntries.IsDeemedPositive', 'AllLedgerEntries.IsPartyLedger',
  'AllLedgerEntries.BillAllocations.*', 'AllLedgerEntries.CostCentreAllocations.*', 'AllLedgerEntries.CategoryAllocations.*',
  'AllInventoryEntries.StockItemName', 'AllInventoryEntries.Amount', 'AllInventoryEntries.ActualQty', 'AllInventoryEntries.BilledQty',
  'AllInventoryEntries.Rate', 'AllInventoryEntries.BatchAllocations.*', 'AllInventoryEntries.AccountingAllocations.*'];

export const voucherRequest = (o, profile = 'full') => voucherCollection('TB_Vouchers', profile === 'lean' ? FETCH_LEAN : FETCH_FULL, o);
