import { toIso, yes, addDays } from './util.js';

const clean = (value) => value === undefined || value === null || String(value).trim() === '' ? null : String(value).trim();
function parseExactDecimal(raw) {
  if (raw === undefined || raw === null) return null;
  let text = String(raw).trim();
  if (!text) return null;
  const equals = text.lastIndexOf('=');
  if (equals >= 0) text = text.slice(equals + 1).trim();
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) { negative = true; text = text.slice(1, -1).trim(); }
  if (/\bDr\.?\s*$/i.test(text)) negative = true;
  text = text.replace(/\b(?:INR|Rs)\.?\s*/gi, '').replace(/[₹,$€£]/g, '').replace(/,/g, '').replace(/\b(?:Dr|Cr)\.?\s*$/i, '').trim();
  text = text.replace(/[^0-9.+-]/g, '');
  if (text.startsWith('-')) { negative = true; text = text.slice(1); }
  else if (text.startsWith('+')) text = text.slice(1);
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(text)) return null;
  let [whole = '0', fraction = ''] = text.split('.');
  whole = whole.replace(/^0+(?=\d)/, '') || '0';
  fraction = fraction.replace(/0+$/, '');
  const magnitude = fraction ? `${whole}.${fraction}` : whole;
  return { negative: negative && !/^0(?:\.0*)?$/.test(magnitude), magnitude, signed: `${negative && !/^0(?:\.0*)?$/.test(magnitude) ? '-' : ''}${magnitude}` };
}
export const amount = (raw) => parseExactDecimal(raw)?.signed ?? null;
const absoluteAmount = (raw) => parseExactDecimal(raw)?.magnitude ?? null;
const isoDate = (raw) => toIso(raw) || null;

function sideAmounts(raw) {
  const value = parseExactDecimal(raw);
  if (!value) return { debit: null, credit: null };
  return {
    debit: value.negative ? value.magnitude : '0',
    credit: value.negative ? '0' : value.magnitude
  };
}

function balance(raw) {
  const value = parseExactDecimal(raw);
  if (!value) return { amount: null, side: null };
  return { amount: value.magnitude, side: value.negative ? 'debit' : value.magnitude === '0' ? null : 'credit' };
}

function nameOf(node) { return clean(node.attr('NAME') ?? node.val('NAME')); }
function boolOrNull(raw) { return raw === undefined || raw === null || raw === '' ? null : yes(raw); }
function deepText(node, name) {
  for (const child of node.children || []) {
    if (child.name === name) return child.text;
    const nested = deepText(child, name);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

export function translateCompany(node) {
  return {
    name: nameOf(node),
    startDate: isoDate(node.val('STARTINGFROM')),
    endDate: isoDate(node.val('ENDINGAT')),
    tallyGuid: clean(node.val('GUID')),
    tallyMasterId: clean(node.val('MASTERID'))
  };
}

// Tally lists the ledger name first and any aliases after it, inside LANGUAGENAME.LIST > NAME.LIST.
function ledgerAliases(node) {
  const names = node.child('LANGUAGENAME.LIST')?.child('NAME.LIST')?.kids('NAME') ?? [];
  return names.slice(1).map((n) => clean(n.text)).filter(Boolean);
}

export function translateMaster(kind, node) {
  const base = {
    name: nameOf(node),
    tallyGuid: clean(node.val('GUID')),
    tallyMasterId: clean(node.val('MASTERID')),
    parent: clean(node.val('PARENT'))
  };
  if (kind === 'ledger') {
    return {
      ...base,
      openingBalance: balance(node.val('OPENINGBALANCE')),
      closingBalance: balance(node.val('CLOSINGBALANCE')),
      billWiseEnabled: boolOrNull(node.val('ISBILLWISEON')),
      billCreditPeriod: clean(node.val('BILLCREDITPERIOD')),
      costCentresEnabled: boolOrNull(node.val('ISCOSTCENTRESON')),
      mailingName: clean(node.val('MAILINGNAME')),
      state: clean(node.val('LEDSTATENAME')),
      country: clean(node.val('COUNTRYNAME')),
      gstRegistrationType: clean(node.val('GSTREGISTRATIONTYPE')),
      partyGstin: clean(node.val('PARTYGSTIN')),
      email: clean(node.val('EMAIL')),
      phone: clean(node.val('LEDGERPHONE')),
      pincode: clean(node.val('PINCODE')),
      incomeTaxNumber: clean(node.val('INCOMETAXNUMBER')) ?? null,
      aliases: ledgerAliases(node)
    };
  }
  if (kind === 'group') {
    return {
      ...base,
      isRevenue: boolOrNull(node.val('ISREVENUE')),
      isDeemedPositive: boolOrNull(node.val('ISDEEMEDPOSITIVE')),
      isReserved: boolOrNull(node.val('ISRESERVED'))
    };
  }
  if (kind === 'stockItem' || kind === 'stockitem') {
    return {
      ...base,
      baseUnits: clean(node.val('BASEUNITS')),
      openingQuantity: clean(node.val('OPENINGBALANCE')),
      openingValue: amount(node.val('OPENINGVALUE')),
      closingQuantity: clean(node.val('CLOSINGBALANCE')),
      closingValue: amount(node.val('CLOSINGVALUE')),
      batchWiseEnabled: boolOrNull(node.val('ISBATCHWISEON')),
      gstApplicable: clean(node.val('GSTAPPLICABLE'))
    };
  }
  if (kind === 'voucherType') return { ...base, parent: clean(node.val('PARENT')) };
  throw new Error(`Unsupported master type: ${kind}`);
}

function translateBillAllocation(node) {
  return { name: clean(node.val('NAME')), billType: clean(node.val('BILLTYPE')), ...sideAmounts(node.val('AMOUNT')) };
}
function translateCostAllocation(node, category = null) {
  return {
    category: clean(category ?? node.val('CATEGORY')),
    name: clean(node.val('NAME') ?? node.val('COSTCENTRENAME')),
    ...sideAmounts(node.val('AMOUNT'))
  };
}
function translateLedgerEntry(node, origin) {
  const costAllocations = [
    ...node.kids('COSTCENTREALLOCATIONS.LIST').map((item) => translateCostAllocation(item)),
    ...node.kids('CATEGORYALLOCATIONS.LIST').flatMap((group) => group.kids('COSTCENTREALLOCATIONS.LIST').map((item) => translateCostAllocation(item, group.val('CATEGORY'))))
  ];
  return {
    ledgerName: clean(node.val('LEDGERNAME')),
    ...sideAmounts(node.val('AMOUNT')),
    isDeemedPositive: boolOrNull(node.val('ISDEEMEDPOSITIVE')),
    isPartyLedger: boolOrNull(node.val('ISPARTYLEDGER')),
    origin,
    billAllocations: node.kids('BILLALLOCATIONS.LIST').map(translateBillAllocation),
    costCentreAllocations: costAllocations
  };
}
function translateBatch(node) {
  return {
    batchName: clean(node.val('BATCHNAME')),
    godownName: clean(node.val('GODOWNNAME')),
    amount: amount(node.val('AMOUNT')),
    billedQuantity: clean(node.val('BILLEDQTY')),
    actualQuantity: clean(node.val('ACTUALQTY'))
  };
}
function translateInventoryLine(node, origin) {
  const allocations = node.kids('ACCOUNTINGALLOCATIONS.LIST').map((item) => translateLedgerEntry(item, 'inventory_allocation'));
  return {
    stockItemName: clean(node.val('STOCKITEMNAME')),
    amount: amount(node.val('AMOUNT')),
    billedQuantity: clean(node.val('BILLEDQTY')),
    actualQuantity: clean(node.val('ACTUALQTY')),
    rate: clean(node.val('RATE')),
    unit: clean(node.val('UNIT')),
    origin,
    batches: node.kids('BATCHALLOCATIONS.LIST').map(translateBatch),
    accountingAllocations: allocations
  };
}

export function translateVoucher(node) {
  const allLedger = node.kids('ALLLEDGERENTRIES.LIST');
  const regularLedger = node.kids('LEDGERENTRIES.LIST');
  const ledgerNodes = allLedger.length ? allLedger : regularLedger;
  const allInventory = node.kids('ALLINVENTORYENTRIES.LIST');
  const regularInventory = node.kids('INVENTORYENTRIES.LIST');
  const inventoryNodes = allInventory.length ? allInventory : regularInventory;

  return {
    tallyGuid: clean(node.val('GUID')),
    tallyMasterId: clean(node.val('MASTERID')),
    tallyRemoteId: clean(node.attr('REMOTEID')),
    tallyVoucherKey: clean(node.attr('VCHKEY')),
    date: isoDate(node.val('DATE')),
    dateAsReturnedByTally: clean(node.val('DATE')),
    voucherType: clean(node.val('VOUCHERTYPENAME') || node.attr('VCHTYPE')),
    voucherNumber: clean(node.val('VOUCHERNUMBER')),
    partyName: clean(node.val('PARTYLEDGERNAME')),
    amount: absoluteAmount(node.val('AMOUNT')),
    reference: clean(node.val('REFERENCE')),
    narration: clean(node.val('NARRATION')),
    isCancelled: yes(node.val('ISCANCELLED')),
    isOptional: yes(node.val('ISOPTIONAL')),
    ledgerEntriesSource: allLedger.length ? 'ALLLEDGERENTRIES.LIST' : 'LEDGERENTRIES.LIST',
    ledgerEntries: ledgerNodes.map((entry) => translateLedgerEntry(entry, allLedger.length ? 'all_ledger_entries' : 'ledger_entries')),
    inventoryLinesSource: allInventory.length ? 'ALLINVENTORYENTRIES.LIST' : 'INVENTORYENTRIES.LIST',
    inventoryLines: inventoryNodes.map((entry) => translateInventoryLine(entry, allInventory.length ? 'all_inventory_entries' : 'inventory_entries')).filter((line) => line.stockItemName)
  };
}

// One pending bill (an invoice or advance still open in Tally), as of the date asked for.
// A debit closing balance means the client owes the firm; a credit balance is an advance or credit.
export function translatePendingBill(node) {
  const billDate = isoDate(node.val('BILLDATE'));
  const billDueDate = isoDate(node.val('BILLDUEDATE'));
  const days = /(\d+)\s*Day/i.exec(node.val('BILLCREDITPERIOD') ?? '');
  const creditPeriodDays = days ? Number(days[1]) : null;
  const dueDate = billDueDate ?? (billDate && creditPeriodDays !== null ? addDays(billDate, creditPeriodDays) : billDate);
  return {
    ledgerName: clean(node.val('PARENT')),
    reference: clean(node.val('NAME')) ?? nameOf(node),
    billDate,
    creditPeriodDays,
    dueDate,
    isAdvance: boolOrNull(node.val('ISADVANCE')),
    openingBalance: balance(node.val('OPENINGBALANCE')),
    closingBalance: balance(node.val('CLOSINGBALANCE'))
  };
}

export function translateLedgerBalance(node) {
  return {
    name: nameOf(node),
    tallyGuid: clean(node.val('GUID')),
    tallyMasterId: clean(node.val('MASTERID')),
    parent: clean(node.val('PARENT')),
    openingBalance: balance(node.val('OPENINGBALANCE')),
    closingBalance: balance(node.val('CLOSINGBALANCE')),
    isDeemedPositive: boolOrNull(node.val('ISDEEMEDPOSITIVE'))
  };
}

export function translateTrialBalanceRows(nodes) {
  let pendingName = null;
  const rows = [];
  for (const node of nodes) {
    if (node.name === 'DSPACCNAME') {
      pendingName = clean(deepText(node, 'DSPDISPNAME'));
    } else if (node.name === 'DSPACCINFO') {
      const debit = absoluteAmount(deepText(node, 'DSPCLDRAMTA'));
      const credit = absoluteAmount(deepText(node, 'DSPCLCRAMTA'));
      rows.push({ name: pendingName, closingDebit: debit, closingCredit: credit });
      pendingName = null;
    }
  }
  return rows;
}

export function voucherIdentity(voucher) {
  if (voucher.tallyGuid && !/^0+$/.test(voucher.tallyGuid.replaceAll('-', ''))) return `g:${voucher.tallyGuid.toLowerCase()}`;
  if (voucher.tallyMasterId && voucher.tallyMasterId !== '0') return `m:${voucher.tallyMasterId}`;
  if (voucher.tallyRemoteId) return `r:${voucher.tallyRemoteId}`;
  if (voucher.tallyVoucherKey) return `k:${voucher.tallyVoucherKey}`;
  if (voucher.date && voucher.voucherType && voucher.voucherNumber) return `c:${voucher.date}|${voucher.voucherType}|${voucher.voucherNumber}|${voucher.partyName || ''}`;
  return null;
}

export function translateCensusRecord(node) {
  return {
    tallyGuid: clean(node.val('GUID')),
    tallyMasterId: clean(node.val('MASTERID')),
    date: isoDate(node.val('DATE')),
    voucherType: clean(node.val('VOUCHERTYPENAME') || node.attr('VCHTYPE')),
    voucherNumber: clean(node.val('VOUCHERNUMBER')),
    isCancelled: yes(node.val('ISCANCELLED')),
    isOptional: yes(node.val('ISOPTIONAL'))
  };
}
