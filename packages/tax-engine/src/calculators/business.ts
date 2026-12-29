import { BusinessIncomeBreakdown, BusinessIncomeInput } from '../types';

/** Section 44AD deemed profit on turnover received through banking channels and in cash. */
const SECTION_44AD_DIGITAL_RATE = 0.06;
const SECTION_44AD_CASH_RATE = 0.08;
/** Section 44ADA deemed profit on gross professional receipts. */
const SECTION_44ADA_RATE = 0.5;

/** Cash share of receipts up to which the higher presumptive limits apply. */
const LOW_CASH_SHARE = 0.05;

export interface PresumptiveLimit {
  limit: number;
  exceeded: boolean;
}

/**
 * Turnover limit of the chosen presumptive scheme. The higher limits for receipts that are at
 * least 95% non-cash apply from FY 2023-24.
 */
export function presumptiveLimit(
  presumptive: NonNullable<BusinessIncomeInput['presumptive']>,
  assessmentYear: string,
): PresumptiveLimit {
  const digital = Math.max(0, presumptive.digitalReceipts ?? 0);
  const cash = Math.max(0, presumptive.cashReceipts ?? 0);
  const turnover = digital + cash;
  const higherLimit =
    Number(assessmentYear.slice(2, 6)) >= 2023 && cash <= turnover * LOW_CASH_SHARE;
  const limit =
    presumptive.scheme === '44AD'
      ? higherLimit
        ? 30000000
        : 20000000
      : higherLimit
        ? 7500000
        : 5000000;
  return { limit, exceeded: turnover > limit };
}

/**
 * Splits business income the way the Income-tax Act does. Futures and options are
 * non-speculative business income; intraday equity trades are speculative (Section 43(5)), so
 * their losses are ring-fenced.
 */
export function calculateBusinessIncome(input?: BusinessIncomeInput): BusinessIncomeBreakdown {
  const presumptive = input?.presumptive;
  const digital = Math.max(0, presumptive?.digitalReceipts ?? 0);
  const cash = Math.max(0, presumptive?.cashReceipts ?? 0);
  const presumptiveIncome = !presumptive
    ? 0
    : presumptive.scheme === '44AD'
      ? digital * SECTION_44AD_DIGITAL_RATE + cash * SECTION_44AD_CASH_RATE
      : (digital + cash) * SECTION_44ADA_RATE;
  const regular = input?.regularProfitOrLoss ?? 0;
  const fno = input?.fnoProfitOrLoss ?? 0;

  return {
    presumptiveIncome,
    regularProfitOrLoss: regular,
    fnoProfitOrLoss: fno,
    nonSpeculativeTotal: presumptiveIncome + regular + fno,
    speculativeTotal: input?.intradayProfitOrLoss ?? 0,
  };
}
