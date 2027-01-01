import { calculateSlabTax } from './slabTax';
import { calculateUsLocalTax, US_LOCAL_TAX_CONFIGS } from './usLocal';
import { calculateUsStateTax } from './usState';
import {
  InternationalTaxResult,
  SlabBracket,
  UsFilingStatus,
  UsTaxCalculationInput,
} from '../types';

/**
 * 2026 federal ordinary income tax brackets by filing status (IRS Rev. Proc. 2025-32).
 */
const FEDERAL_BRACKETS: Record<UsFilingStatus, SlabBracket[]> = {
  single: [
    { from: 0, to: 12400, rate: 0.1 },
    { from: 12400, to: 50400, rate: 0.12 },
    { from: 50400, to: 105700, rate: 0.22 },
    { from: 105700, to: 201775, rate: 0.24 },
    { from: 201775, to: 256225, rate: 0.32 },
    { from: 256225, to: 640600, rate: 0.35 },
    { from: 640600, to: null, rate: 0.37 },
  ],
  marriedJoint: [
    { from: 0, to: 24800, rate: 0.1 },
    { from: 24800, to: 100800, rate: 0.12 },
    { from: 100800, to: 211400, rate: 0.22 },
    { from: 211400, to: 403550, rate: 0.24 },
    { from: 403550, to: 512450, rate: 0.32 },
    { from: 512450, to: 768700, rate: 0.35 },
    { from: 768700, to: null, rate: 0.37 },
  ],
  marriedSeparate: [
    { from: 0, to: 12400, rate: 0.1 },
    { from: 12400, to: 50400, rate: 0.12 },
    { from: 50400, to: 105700, rate: 0.22 },
    { from: 105700, to: 201775, rate: 0.24 },
    { from: 201775, to: 256225, rate: 0.32 },
    { from: 256225, to: 384350, rate: 0.35 },
    { from: 384350, to: null, rate: 0.37 },
  ],
  headOfHousehold: [
    { from: 0, to: 17700, rate: 0.1 },
    { from: 17700, to: 67450, rate: 0.12 },
    { from: 67450, to: 105700, rate: 0.22 },
    { from: 105700, to: 201750, rate: 0.24 },
    { from: 201750, to: 256200, rate: 0.32 },
    { from: 256200, to: 640600, rate: 0.35 },
    { from: 640600, to: null, rate: 0.37 },
  ],
};

/**
 * 2026 standard deductions (IRS Rev. Proc. 2025-32, reflecting the One Big Beautiful Bill Act).
 */
const STANDARD_DEDUCTION: Record<UsFilingStatus, number> = {
  single: 16100,
  marriedJoint: 32200,
  marriedSeparate: 16100,
  headOfHousehold: 24150,
};

/** 2026 taxable-income thresholds where the 15% and 20% long-term capital gains rates start. */
const CAPITAL_GAINS_THRESHOLDS: Record<UsFilingStatus, { fifteen: number; twenty: number }> = {
  single: { fifteen: 49450, twenty: 545500 },
  marriedJoint: { fifteen: 98900, twenty: 613700 },
  marriedSeparate: { fifteen: 49450, twenty: 306850 },
  headOfHousehold: { fifteen: 66200, twenty: 579600 },
};

/** Child tax credit and credit for other dependents, with the AGI phase-out. */
const CHILD_TAX_CREDIT = 2200;
const OTHER_DEPENDENT_CREDIT = 500;
const CTC_PHASE_OUT_THRESHOLD: Record<UsFilingStatus, number> = {
  single: 200000,
  marriedJoint: 400000,
  marriedSeparate: 200000,
  headOfHousehold: 200000,
};
/** The credit falls by $50 for every $1,000, or part thereof, of income above the threshold. */
const CTC_PHASE_OUT_PER_THOUSAND = 50;

/** 2026 payroll taxes (Social Security wage base per the SSA). */
const SOCIAL_SECURITY_WAGE_BASE = 184500;
const SOCIAL_SECURITY_RATE = 0.062;
const MEDICARE_RATE = 0.0145;
const ADDITIONAL_MEDICARE_RATE = 0.009;
const SELF_EMPLOYMENT_TAXABLE_SHARE = 0.9235;

/**
 * Shared thresholds for the additional Medicare tax and the net investment income tax. The
 * additional Medicare tax compares earned income against the threshold, while the net investment
 * income tax compares adjusted gross income against the same amounts.
 */
const HIGH_INCOME_THRESHOLD: Record<UsFilingStatus, number> = {
  single: 200000,
  marriedJoint: 250000,
  marriedSeparate: 125000,
  headOfHousehold: 200000,
};
const NIIT_RATE = 0.038;

/** Above-the-line cap on the student loan interest deduction. */
const STUDENT_LOAN_INTEREST_CAP = 2500;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function positive(value: number | undefined): number {
  return Math.max(0, value ?? 0);
}

/** Self-employment tax (Social Security and Medicare) on net self-employment earnings. */
export function usSelfEmploymentTax(selfEmploymentIncome: number, wages: number): number {
  const netEarnings = Math.max(0, selfEmploymentIncome) * SELF_EMPLOYMENT_TAXABLE_SHARE;
  if (netEarnings <= 0) return 0;
  const socialSecurityBase = Math.max(
    0,
    Math.min(netEarnings, SOCIAL_SECURITY_WAGE_BASE - Math.max(0, wages)),
  );
  return round2(socialSecurityBase * SOCIAL_SECURITY_RATE * 2 + netEarnings * MEDICARE_RATE * 2);
}

/** Employee Social Security and Medicare tax withheld on wages. */
export function usFicaTax(wages: number): number {
  const earnings = Math.max(0, wages);
  return round2(
    Math.min(earnings, SOCIAL_SECURITY_WAGE_BASE) * SOCIAL_SECURITY_RATE + earnings * MEDICARE_RATE,
  );
}

/**
 * Tax on qualified dividends and net long-term capital gains, stacked on top of ordinary taxable
 * income at the 0%, 15% and 20% preferential rates.
 */
export function usCapitalGainsTax(
  preferentialIncome: number,
  ordinaryTaxableIncome: number,
  filingStatus: UsFilingStatus,
): number {
  const gains = Math.max(0, preferentialIncome);
  if (gains <= 0) return 0;
  const { fifteen, twenty } = CAPITAL_GAINS_THRESHOLDS[filingStatus];
  const start = Math.max(0, ordinaryTaxableIncome);
  const end = start + gains;
  const inBand = (from: number, to: number | null) =>
    Math.max(0, Math.min(end, to ?? Infinity) - Math.max(start, from));
  return round2(inBand(fifteen, twenty) * 0.15 + inBand(twenty, null) * 0.2);
}

/** Child tax credit and credit for other dependents after the AGI phase-out. */
export function usChildTaxCredit(
  dependentsUnder17: number,
  otherDependents: number,
  adjustedGrossIncome: number,
  filingStatus: UsFilingStatus,
): number {
  const base =
    Math.max(0, dependentsUnder17) * CHILD_TAX_CREDIT +
    Math.max(0, otherDependents) * OTHER_DEPENDENT_CREDIT;
  if (base <= 0) return 0;
  const excess = Math.max(0, adjustedGrossIncome - CTC_PHASE_OUT_THRESHOLD[filingStatus]);
  const reduction = Math.ceil(excess / 1000) * CTC_PHASE_OUT_PER_THOUSAND;
  return round2(Math.max(0, base - reduction));
}

/**
 * Estimates the US federal (and optionally state and local) tax liability of a resident individual for the
 * 2026 tax year, covering wages, self-employment, investment income, above-the-line adjustments,
 * the standard or itemised deduction, preferential capital gains rates, the child tax credit,
 * payroll taxes and the net investment income tax.
 */
export function calculateUsTax(input: UsTaxCalculationInput): InternationalTaxResult {
  const filingStatus = input.filingStatus ?? 'single';
  const wages = positive(input.annualIncome) + positive(input.bonus);
  const selfEmploymentIncome = positive(input.selfEmploymentIncome);
  const interestIncome = positive(input.interestIncome);
  const ordinaryDividends = positive(input.ordinaryDividends);
  const qualifiedDividends = positive(input.qualifiedDividends);
  const shortTermCapitalGains = positive(input.shortTermCapitalGains);
  const longTermCapitalGains = positive(input.longTermCapitalGains);
  const otherIncome = positive(input.otherIncome);

  const ordinaryIncome = round2(
    wages +
      selfEmploymentIncome +
      interestIncome +
      ordinaryDividends +
      shortTermCapitalGains +
      otherIncome,
  );
  const preferentialIncome = round2(qualifiedDividends + longTermCapitalGains);
  const grossIncome = round2(ordinaryIncome + preferentialIncome);

  const selfEmploymentTax = usSelfEmploymentTax(selfEmploymentIncome, wages);
  const adjustments = round2(
    positive(input.retirementContributions) +
      positive(input.hsaContributions) +
      Math.min(positive(input.studentLoanInterest), STUDENT_LOAN_INTEREST_CAP) +
      selfEmploymentTax / 2,
  );
  const adjustedGrossIncome = round2(Math.max(0, grossIncome - adjustments));

  const standardDeduction = STANDARD_DEDUCTION[filingStatus];
  const itemizedDeductions = positive(input.itemizedDeductions);
  const deductionUsed = Math.max(standardDeduction, itemizedDeductions);

  const taxableIncome = round2(Math.max(0, adjustedGrossIncome - deductionUsed));
  // Preferential income sits at the top of taxable income; the rest is taxed at ordinary rates.
  const ordinaryTaxableIncome = round2(Math.max(0, taxableIncome - preferentialIncome));
  const ordinaryTax = round2(
    calculateSlabTax(ordinaryTaxableIncome, FEDERAL_BRACKETS[filingStatus]),
  );
  const capitalGainsTax = usCapitalGainsTax(
    Math.min(preferentialIncome, taxableIncome),
    ordinaryTaxableIncome,
    filingStatus,
  );
  const incomeTax = round2(ordinaryTax + capitalGainsTax);

  const childTaxCredit = usChildTaxCredit(
    positive(input.dependentsUnder17),
    positive(input.otherDependents),
    adjustedGrossIncome,
    filingStatus,
  );
  // Credits are treated as non-refundable: they can reduce the tax to zero but never below it.
  const taxCredits = round2(Math.min(incomeTax, childTaxCredit));

  const ficaTax = usFicaTax(wages);
  const earnedIncome = wages + selfEmploymentIncome * SELF_EMPLOYMENT_TAXABLE_SHARE;
  const additionalMedicareTax = round2(
    Math.max(0, earnedIncome - HIGH_INCOME_THRESHOLD[filingStatus]) * ADDITIONAL_MEDICARE_RATE,
  );

  const netInvestmentIncome =
    interestIncome +
    ordinaryDividends +
    qualifiedDividends +
    shortTermCapitalGains +
    longTermCapitalGains;
  const netInvestmentIncomeTax = round2(
    Math.min(netInvestmentIncome, Math.max(0, adjustedGrossIncome - HIGH_INCOME_THRESHOLD[filingStatus])) *
      NIIT_RATE,
  );

  const stateResult = input.state
    ? calculateUsStateTax(grossIncome, input.state, filingStatus)
    : undefined;
  const stateTaxableIncome = stateResult?.stateTaxableIncome ?? grossIncome;
  // A locality left over from another state is ignored rather than taxed on the wrong base.
  const localTax =
    input.locality && US_LOCAL_TAX_CONFIGS[input.locality].state === input.state
      ? calculateUsLocalTax(
          input.locality,
          {
            stateTaxableIncome,
            earnedIncome: wages + selfEmploymentIncome,
            grossIncome,
            stateTax: stateResult?.stateTax ?? 0,
            dependentsUnder17: positive(input.dependentsUnder17),
            otherDependents: positive(input.otherDependents),
          },
          filingStatus,
        )
      : round2(
          ({
            stateTaxableIncome,
            earnedIncome: wages + selfEmploymentIncome,
            grossIncome,
            stateTax: stateResult?.stateTax ?? 0,
          }[input.localTaxBase ?? 'stateTaxableIncome'] *
            positive(input.localTaxRate)) /
            100,
        );
  const totalTaxLiability = round2(
    incomeTax -
      taxCredits +
      ficaTax +
      selfEmploymentTax +
      additionalMedicareTax +
      netInvestmentIncomeTax +
      (stateResult?.stateTax ?? 0) +
      localTax,
  );

  return {
    country: 'us',
    currency: 'USD',
    grossIncome,
    standardDeduction: deductionUsed,
    taxableIncome,
    incomeTax,
    taxCredits,
    ...(stateResult
      ? {
          state: stateResult.state,
          stateTax: stateResult.stateTax,
          stateTaxableIncome: stateResult.stateTaxableIncome,
        }
      : {}),
    ...(localTax > 0 ? { localTax } : {}),
    totalTaxLiability,
    effectiveTaxRate: grossIncome > 0 ? (totalTaxLiability / grossIncome) * 100 : 0,
    us: {
      filingStatus,
      wages: round2(wages),
      ordinaryIncome,
      preferentialIncome,
      adjustments,
      adjustedGrossIncome,
      standardDeduction,
      itemizedDeductions,
      deductionUsed,
      ordinaryTaxableIncome,
      ordinaryTax,
      capitalGainsTax,
      childTaxCredit,
      ficaTax,
      selfEmploymentTax,
      additionalMedicareTax,
      netInvestmentIncomeTax,
      netIncome: round2(grossIncome - totalTaxLiability),
    },
  };
}
