import { describe, expect, it } from 'vitest';
// @ts-ignore plain JS
import { parseQty, normParent, signedBalance, baseTypeResolver, mapVoucher } from '../src/mapper.js';

describe('mapper', () => {
  it('parses quantities and rates', () => {
    expect(parseQty(' 10 Nos')).toEqual({ n: 10, unit: 'Nos' });
    expect(parseQty('10.00/Nos')).toEqual({ n: 10, unit: 'Nos' });
    expect(parseQty('1,250.5 Kgs').n).toBe(1250.5);
    expect(parseQty('').n).toBe(0);
  });
  it('normalises the Primary parent and signs balances debit-positive', () => {
    expect(normParent('\u0004 Primary')).toBeNull();
    expect(normParent(' Bank Accounts ')).toBe('Bank Accounts');
    expect(signedBalance({ amount: '100', side: 'debit' })).toBe(100);
    expect(signedBalance({ amount: '100', side: 'credit' })).toBe(-100);
    expect(signedBalance({ amount: null, side: null })).toBeNull();
  });
  it('resolves custom voucher types to their base type', () => {
    const base = baseTypeResolver([{ name: 'Certificate', parent: 'Sales' }, { name: 'Delivery Challan', parent: 'Delivery Note' }]);
    expect(base('Certificate')).toBe('sales');
    expect(base('Credit Note')).toBe('creditnote');
    expect(base('Delivery Challan')).toBe('other');
  });
  it('maps a voucher with debit/credit strings and recovers entries held only in inventory allocations', () => {
    const v: any = {
      tallyGuid: 'abc-1', date: '2026-05-01', voucherType: 'Sales', voucherNumber: '1', partyName: 'X', narration: null, isCancelled: false, isOptional: false,
      ledgerEntries: [{ ledgerName: 'X', debit: '118', credit: '0', billAllocations: [{ name: 'INV1', billType: 'New Ref', debit: '118', credit: '0' }] }, { ledgerName: 'GST', debit: '0', credit: '18' }],
      inventoryLines: [{ stockItemName: 'Widget', amount: '100', billedQuantity: ' 10 Nos', rate: '10.00/Nos', accountingAllocations: [{ ledgerName: 'Sales', debit: '0', credit: '100' }] }]
    };
    const m = mapVoucher(v, () => 'sales');
    expect(m.entries.map((e: any) => [e.ledger, e.amount])).toEqual([['X', 118], ['GST', -18], ['Sales', -100]]);
    expect(m.entries[0].bills[0]).toEqual({ ref: 'INV1', type: 'New Ref', amount: 118 });
    expect(m.inventory[0]).toMatchObject({ item: 'Widget', qty: 10, rate: 10, amount: 100, unit: 'Nos' });
  });
  it('drops entries of cancelled vouchers and skips unidentifiable ones', () => {
    const base: any = { date: '2026-05-01', voucherType: 'Sales', ledgerEntries: [{ ledgerName: 'X', debit: '5', credit: '0' }], inventoryLines: [] };
    expect(mapVoucher({ ...base, tallyGuid: 'g1', isCancelled: true }, () => 'sales').entries).toEqual([]);
    expect(mapVoucher({ ...base }, () => 'sales')).toBeNull();
  });
});
