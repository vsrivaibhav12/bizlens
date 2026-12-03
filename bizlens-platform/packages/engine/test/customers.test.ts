import { describe, expect, it } from 'vitest';
import { BooksIndex, analyseCustomers } from '../src/index.ts';
import type { Books, Voucher } from '../src/types.ts';

const base = (vouchers: Voucher[]): Books => ({
  company: 'T', from: '2026-01-01', to: '2026-06-30', asOf: '2026-06-30',
  groups: [{ name: 'Sundry Debtors', parent: 'Current Assets' }, { name: 'Sales Accounts', parent: null }, { name: 'Bank Accounts', parent: 'Current Assets' }],
  ledgers: [{ name: 'Acme', parent: 'Sundry Debtors', opening: 0 }, { name: 'Sales', parent: 'Sales Accounts', opening: 0 }, { name: 'Bank', parent: 'Bank Accounts', opening: 0 }],
  vouchers, pendingBills: [], stock: []
});
const sale = (id: string, date: string, amt: number, ref: string): Voucher => ({ id, date, type: 'Sales', baseType: 'sales', number: ref, party: 'Acme', narration: '', cancelled: false, optional: false, inventory: [], entries: [{ ledger: 'Acme', amount: amt, bills: [{ ref, type: 'New Ref', amount: amt }] }, { ledger: 'Sales', amount: -amt }] });
const receipt = (id: string, date: string, amt: number, bills: { ref: string; type: string; amount: number }[]): Voucher => ({ id, date, type: 'Receipt', baseType: 'receipt', number: id, party: 'Acme', narration: '', cancelled: false, optional: false, inventory: [], entries: [{ ledger: 'Bank', amount: amt }, { ledger: 'Acme', amount: -amt, bills }] });

describe('customer settlement', () => {
  const vs = [sale('S1', '2026-01-10', 1000, 'INV1'), sale('S2', '2026-02-10', 2000, 'INV2'), receipt('R1', '2026-03-10', 2000, [{ ref: 'INV2', type: 'Agst Ref', amount: -2000 }])];
  it('settles the invoice named in Tally, not the oldest one', () => {
    const r = analyseCustomers(new BooksIndex(base(vs)), '2026-01-01', '2026-06-30').rows[0];
    expect(r.method).toBe('bill-reference');
    expect(r.openInvoices.map((i) => i.ref)).toEqual(['INV1']);
    expect(r.outstanding).toBeCloseTo(1000, 2);
    expect(r.avgDaysToPay).toBeCloseTo(28, 0); // 10 Feb → 10 Mar, not 10 Jan → 10 Mar
  });
  it('falls back to FIFO, and says so, when receipts carry no reference', () => {
    const r = analyseCustomers(new BooksIndex(base([vs[0], vs[1], receipt('R1', '2026-03-10', 2000, [])])), '2026-01-01', '2026-06-30').rows[0];
    expect(r.method).toBe('fifo');
    expect(r.openInvoices.map((i) => i.ref)).toEqual(['INV2']);
    expect(r.openInvoices[0].open).toBeCloseTo(1000, 2);
  });
  it('treats an advance as on-account rather than payment of an invoice, and reconciles to the ledger', () => {
    const books = base([sale('S1', '2026-01-10', 1000, 'INV1'), receipt('R1', '2026-01-05', 400, [{ ref: 'ADV', type: 'Advance', amount: -400 }])]);
    const c = analyseCustomers(new BooksIndex(books), '2026-01-01', '2026-06-30');
    expect(c.rows[0].onAccount).toBeCloseTo(400, 2); // received before the invoice existed: held on account
    expect(c.rows[0].outstanding).toBeCloseTo(600, 2);
    expect(c.reconciliation.matched).toBe(true);
  });
  it('credit notes reduce sales and are not counted as payments', () => {
    const cn: Voucher = { ...receipt('C1', '2026-02-01', 300, []), baseType: 'creditnote', type: 'Credit Note', entries: [{ ledger: 'Sales', amount: 300 }, { ledger: 'Acme', amount: -300 }] };
    const r = analyseCustomers(new BooksIndex(base([sale('S1', '2026-01-10', 1000, 'INV1'), cn])), '2026-01-01', '2026-06-30').rows[0];
    expect(r.sales).toBeCloseTo(700, 2);
    expect(r.returns).toBeCloseTo(300, 2);
    expect(r.avgDaysToPay).toBeNull();
    expect(r.outstanding).toBeCloseTo(700, 2);
  });
  it('measures concentration against all business sales including unattributed', () => {
    const c = analyseCustomers(new BooksIndex(base(vs)), '2026-01-01', '2026-06-30', { businessSales: 6000 });
    expect(c.rows[0].shareOfSales).toBeCloseTo(0.5, 6);
    expect(c.unattributedSales).toBeCloseTo(3000, 2);
  });
  it('labels margins as estimated when no item costs exist', () => {
    expect(analyseCustomers(new BooksIndex(base(vs)), '2026-01-01', '2026-06-30').rows[0].marginEstimated).toBe(true);
  });
});
