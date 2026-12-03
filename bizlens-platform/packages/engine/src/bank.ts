import { BooksIndex } from './books.ts';
import { computeBS } from './bs.ts';
import { classifyCosts } from './classify.ts';
import { computePL } from './pl.ts';
import { daysBetween, fmtInr, monthsInPeriod, sum } from './util.ts';
import type { ClassOverride, Finding } from './types.ts';

export interface BankReadiness {
  drawingPower: {
    stock: number; stockMargin: number; eligibleDebtors: number; debtorMargin: number; creditorsForStock: number;
    total: number; sanctionedLimit: number | null; utilised: number; headroom: number | null; utilisationPct: number | null;
    excludedDebtors: number;
  };
  dscr: { ebitda: number; pat: number; depreciation: number; interest: number; principalRepaid: number; obligations: number; value: number | null; annualised: boolean };
  loans: { ledger: string; balance: number; repaidInPeriod: number; monthlyRepayment: number; monthsToClear: number | null }[];
  findings: Finding[];
}

export interface BankParams {
  stockMargin?: number; debtorMargin?: number; maxDebtorAgeDays?: number; sanctionedLimit?: number | null; deductCreditors?: boolean;
}

/** Drawing-power style statement + DSCR + loan run-off, built straight from the books. */
export function bankReadiness(ix: BooksIndex, from: string, to: string, p: BankParams = {}, overrides: ClassOverride[] = []): BankReadiness {
  const stockMargin = p.stockMargin ?? 0.25, debtorMargin = p.debtorMargin ?? 0.25, maxAge = p.maxDebtorAgeDays ?? 90;
  const bs = computeBS(ix, to);
  const pl = computePL(ix, from, to);
  const cls = classifyCosts(ix, from, to, overrides);
  const dep = sum(cls.filter((c) => c.cls === 'depreciation').map((c) => ix.movement(c.ledger, from, to)));
  const interest = sum(cls.filter((c) => c.cls === 'interest').map((c) => ix.movement(c.ledger, from, to)));

  // eligible debtors: bills not older than maxAge (from pending bills if present, else all debtor balances)
  let eligible = bs.receivables, excluded = 0;
  const recvBills = ix.books.pendingBills.filter((b) => b.amount > 0 && !b.isAdvance);
  if (recvBills.length) {
    const ok = sum(recvBills.filter((b) => !b.billDate || daysBetween(b.billDate, ix.books.asOf) <= maxAge).map((b) => b.amount));
    const all = sum(recvBills.map((b) => b.amount));
    eligible = Math.min(bs.receivables, ok); excluded = Math.max(0, all - ok);
  }
  const creditorsForStock = p.deductCreditors ? Math.min(bs.payables, bs.inventory) : 0;
  const dp = Math.max(0, bs.inventory * (1 - stockMargin) + eligible * (1 - debtorMargin) - creditorsForStock);
  const utilised = bs.shortTermBorrowings;
  const sanctioned = p.sanctionedLimit ?? null;
  const limitForHeadroom = sanctioned != null ? Math.min(sanctioned, dp) : dp;

  // loans
  const loans: BankReadiness['loans'] = [];
  const months = monthsInPeriod(from, to);
  let principal = 0;
  for (const l of bs.lines.longTermBorrowings ?? []) {
    const repaid = Math.max(0, ix.movement(l.ledger, from, to)); // debits reduce a loan
    principal += repaid;
    const monthly = repaid / months;
    loans.push({ ledger: l.ledger, balance: l.amount, repaidInPeriod: repaid, monthlyRepayment: monthly, monthsToClear: monthly > 0 ? l.amount / monthly : null });
  }
  const ebitda = pl.netProfit + dep + interest;
  const annualFactor = 12 / months;
  const obligations = interest + principal;
  const dscr = obligations > 0 ? (ebitda + 0) / obligations : null;

  const findings: Finding[] = [];
  if (dscr != null && dscr < 1.25) {
    findings.push({ id: 'bank-dscr', area: 'bank', severity: dscr < 1 ? 'critical' : 'warning', title: `DSCR is ${dscr.toFixed(2)}× — lenders look for 1.25× or more`, impact: Math.max(0, obligations * 1.25 - ebitda) * annualFactor, detail: `Operating cash earnings of ${fmtInr(ebitda)} against interest + repayments of ${fmtInr(obligations)}.`, action: 'Improve profitability or restructure repayments before approaching the bank.' });
  }
  if (sanctioned != null && utilised > 0 && utilised / sanctioned > 0.9) {
    findings.push({ id: 'bank-util', area: 'bank', severity: 'warning', title: `Working-capital limit is ${Math.round((utilised / sanctioned) * 100)}% utilised`, impact: 0, detail: `Utilised ${fmtInr(utilised)} of ${fmtInr(sanctioned)} sanctioned. Drawing power supports ${fmtInr(dp)}.`, action: 'Ask for enhancement or reduce stock/debtors.' });
  }
  return {
    drawingPower: { stock: bs.inventory, stockMargin, eligibleDebtors: eligible, debtorMargin, creditorsForStock, total: dp, sanctionedLimit: sanctioned, utilised, headroom: sanctioned != null || utilised ? limitForHeadroom - utilised : null, utilisationPct: limitForHeadroom > 0 ? utilised / limitForHeadroom : null, excludedDebtors: excluded },
    dscr: { ebitda, pat: pl.netProfit, depreciation: dep, interest, principalRepaid: principal, obligations, value: dscr, annualised: false },
    loans, findings
  };
}
