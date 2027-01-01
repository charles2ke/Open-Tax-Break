import { calculateSlabTax } from './slabTax';
import { InternationalTaxResult, UkStudentLoanPlan, UkTaxCalculationInput } from '../types';

/** 2026/27 personal allowance and the income at which it starts to taper away. */
const PERSONAL_ALLOWANCE = 12570;
const ALLOWANCE_TAPER_THRESHOLD = 100000;

/** 2026/27 rate bands, measured on taxable income (income after the personal allowance). */
const BASIC_RATE_LIMIT = 37700;
const HIGHER_RATE_LIMIT = 125140;

const BASIC_RATE = 0.2;
const HIGHER_RATE = 0.4;
const ADDITIONAL_RATE = 0.45;

/**
 * 2026/27 Scottish bands for non-savings income, on taxable income. Savings and dividends keep the
 * UK bands. Source: gov.scot, "Scottish Income Tax: rates and bands 2026 to 2027".
 */
const SCOTTISH_STARTER_LIMIT = 3967;
const SCOTTISH_BASIC_LIMIT = 16956;
const SCOTTISH_INTERMEDIATE_LIMIT = 31092;
const SCOTTISH_HIGHER_LIMIT = 62430;
const SCOTTISH_ADVANCED_LIMIT = 125140;

/** Marriage Allowance: the transferred allowance, relieved at the 20% basic rate. */
const MARRIAGE_ALLOWANCE_TRANSFER = 1260;

/** Dividend ordinary and upper rates rose by 2 percentage points from 6 April 2026. */
const DIVIDEND_BASIC_RATE = 0.1075;
const DIVIDEND_HIGHER_RATE = 0.3575;
const DIVIDEND_ADDITIONAL_RATE = 0.3935;

/** 0% band for savings interest, withdrawn £1 for £1 by non-savings income above the allowance. */
const STARTING_RATE_FOR_SAVINGS = 5000;

/** Personal savings allowance by highest tax rate, and the dividend allowance. */
const PSA_BASIC_RATE_TAXPAYER = 1000;
const PSA_HIGHER_RATE_TAXPAYER = 500;
const DIVIDEND_ALLOWANCE = 500;

/** Class 1 employee National Insurance for 2026/27. */
const NI_PRIMARY_THRESHOLD = 12570;
const NI_UPPER_EARNINGS_LIMIT = 50270;
const NI_MAIN_RATE = 0.08;
const NI_UPPER_RATE = 0.02;

/** Class 4 National Insurance on self-employment profit for 2026/27 (same limits as Class 1). */
const CLASS_4_MAIN_RATE = 0.06;
const CLASS_4_UPPER_RATE = 0.02;

/** Voluntary Class 2 for 2026/27, available when profits are below the small profits threshold. */
const CLASS_2_WEEKLY_RATE = 3.65;
const CLASS_2_SMALL_PROFITS_THRESHOLD = 7105;
const CLASS_2_WEEKS = 52;

/** Student loan repayment thresholds and rates for 2026/27. */
const STUDENT_LOAN_PLANS: Record<
  Exclude<UkStudentLoanPlan, 'none'>,
  { threshold: number; rate: number }
> = {
  plan1: { threshold: 26900, rate: 0.09 },
  plan2: { threshold: 29385, rate: 0.09 },
  plan4: { threshold: 33795, rate: 0.09 },
  plan5: { threshold: 25000, rate: 0.09 },
  postgraduate: { threshold: 21000, rate: 0.06 },
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function positive(value: number | undefined): number {
  return Math.max(0, value ?? 0);
}

/** Personal allowance after the £1 for every £2 taper above £100,000 of adjusted net income. */
export function ukPersonalAllowance(adjustedNetIncome: number): number {
  if (adjustedNetIncome <= ALLOWANCE_TAPER_THRESHOLD) return PERSONAL_ALLOWANCE;
  return Math.max(0, PERSONAL_ALLOWANCE - (adjustedNetIncome - ALLOWANCE_TAPER_THRESHOLD) / 2);
}

/** Class 1 employee National Insurance on salary and bonus. */
export function ukNationalInsurance(employmentEarnings: number): number {
  const earnings = Math.max(0, employmentEarnings);
  const mainBand = Math.max(0, Math.min(earnings, NI_UPPER_EARNINGS_LIMIT) - NI_PRIMARY_THRESHOLD);
  const upperBand = Math.max(0, earnings - NI_UPPER_EARNINGS_LIMIT);
  return round2(mainBand * NI_MAIN_RATE + upperBand * NI_UPPER_RATE);
}

/**
 * Class 4 National Insurance on self-employment profit. When Class 1 is also paid, the main-rate
 * charge is limited by the annual maximum and the profit relieved from it is charged at 2%.
 */
export function ukClass4NationalInsurance(profit: number, employmentEarnings = 0): number {
  const profits = Math.max(0, profit);
  const chargeable = Math.max(0, profits - NI_PRIMARY_THRESHOLD);
  const mainBand = NI_UPPER_EARNINGS_LIMIT - NI_PRIMARY_THRESHOLD;
  const class1MainRatePaid =
    Math.max(0, Math.min(employmentEarnings, NI_UPPER_EARNINGS_LIMIT) - NI_PRIMARY_THRESHOLD) *
    NI_MAIN_RATE;
  const mainRateRoom = Math.max(0, mainBand * CLASS_4_MAIN_RATE - class1MainRatePaid);
  const mainRateProfit = Math.min(chargeable, mainBand, mainRateRoom / CLASS_4_MAIN_RATE);
  return round2(
    mainRateProfit * CLASS_4_MAIN_RATE + (chargeable - mainRateProfit) * CLASS_4_UPPER_RATE,
  );
}

/** Voluntary Class 2 for a full year, or 0 when it is treated as paid or there is no profit. */
export function ukVoluntaryClass2(profit: number): number {
  if (profit <= 0 || profit >= CLASS_2_SMALL_PROFITS_THRESHOLD) return 0;
  return round2(CLASS_2_WEEKLY_RATE * CLASS_2_WEEKS);
}

/**
 * Scottish income tax on taxable non-savings income. Gift Aid widens every band above the starter
 * band.
 */
export function scottishIncomeTax(taxableNonSavings: number, giftAidDonations = 0): number {
  return round2(
    calculateSlabTax(taxableNonSavings, [
      { from: 0, to: SCOTTISH_STARTER_LIMIT, rate: 0.19 },
      { from: SCOTTISH_STARTER_LIMIT, to: SCOTTISH_BASIC_LIMIT + giftAidDonations, rate: 0.2 },
      {
        from: SCOTTISH_BASIC_LIMIT + giftAidDonations,
        to: SCOTTISH_INTERMEDIATE_LIMIT + giftAidDonations,
        rate: 0.21,
      },
      {
        from: SCOTTISH_INTERMEDIATE_LIMIT + giftAidDonations,
        to: SCOTTISH_HIGHER_LIMIT + giftAidDonations,
        rate: 0.42,
      },
      {
        from: SCOTTISH_HIGHER_LIMIT + giftAidDonations,
        to: SCOTTISH_ADVANCED_LIMIT + giftAidDonations,
        rate: 0.45,
      },
      { from: SCOTTISH_ADVANCED_LIMIT + giftAidDonations, to: null, rate: 0.48 },
    ]),
  );
}

/** Annual student loan repayment deducted from earnings above the plan threshold. */
export function ukStudentLoanRepayment(income: number, plan: UkStudentLoanPlan): number {
  if (plan === 'none') return 0;
  const { threshold, rate } = STUDENT_LOAN_PLANS[plan];
  return Math.round(Math.max(0, income - threshold) * rate);
}

/**
 * Taxes a slice of income across the rate bands, starting from the amount of the bands already
 * used by income taxed earlier in the statutory order (non-savings, then savings, then dividends).
 */
function taxSlice(
  amount: number,
  bandsUsed: number,
  basicRateLimit: number,
  higherRateLimit: number,
  rates: { basic: number; higher: number; additional: number },
): number {
  const start = bandsUsed;
  const end = bandsUsed + amount;
  const inBand = (from: number, to: number | null) =>
    Math.max(0, Math.min(end, to ?? Infinity) - Math.max(start, from));
  return (
    inBand(0, basicRateLimit) * rates.basic +
    inBand(basicRateLimit, higherRateLimit) * rates.higher +
    inBand(higherRateLimit, null) * rates.additional
  );
}

/**
 * Estimates the UK income tax, National Insurance and student loan repayments of a UK resident for
 * 2026/27. Savings interest and dividends are stacked on top of non-savings income in the statutory
 * order and keep their own 0% allowances. Scottish taxpayers use the Scottish rates on non-savings
 * income only.
 */
export function calculateUkTax(input: UkTaxCalculationInput): InternationalTaxResult {
  const salary = positive(input.annualIncome);
  const bonus = positive(input.bonus);
  const taxableBenefits = positive(input.taxableBenefits);
  const employmentIncome = salary + bonus + taxableBenefits;
  const selfEmploymentIncome = positive(input.selfEmploymentIncome);
  const otherNonSavingsIncome = selfEmploymentIncome + positive(input.rentalIncome);
  const scottishTaxpayer = input.scottishTaxpayer ?? false;
  const marriageAllowance = input.marriageAllowance ?? 'none';
  const savingsInterest = positive(input.savingsInterest);
  const dividendIncome = positive(input.dividendIncome);
  const giftAidDonations = positive(input.giftAidDonations);
  const studentLoanPlan = input.studentLoanPlan ?? 'none';

  const grossIncome = round2(
    employmentIncome + otherNonSavingsIncome + savingsInterest + dividendIncome,
  );

  // Pension contributions are relieved against non-savings income first.
  const nonSavingsBeforeRelief = employmentIncome + otherNonSavingsIncome;
  const pensionRelief = Math.min(positive(input.pensionContributions), nonSavingsBeforeRelief);
  const nonSavingsIncome = round2(nonSavingsBeforeRelief - pensionRelief);

  const adjustedNetIncome = round2(Math.max(0, grossIncome - pensionRelief - giftAidDonations));
  const fullPersonalAllowance = round2(ukPersonalAllowance(adjustedNetIncome));
  const transferredPersonalAllowance = round2(
    Math.max(0, fullPersonalAllowance - MARRIAGE_ALLOWANCE_TRANSFER),
  );
  const transferTaxableNonSavings = round2(
    Math.max(0, nonSavingsIncome - transferredPersonalAllowance),
  );
  const transferTaxableIncome = round2(
    Math.max(0, nonSavingsIncome + savingsInterest + dividendIncome - transferredPersonalAllowance),
  );
  // Test the transferor's rate bands after the proposed reduction, not before it.
  const canTransferMarriageAllowance =
    marriageAllowance === 'transfer' &&
    transferTaxableIncome <= BASIC_RATE_LIMIT + giftAidDonations &&
    (!scottishTaxpayer ||
      transferTaxableNonSavings <= SCOTTISH_INTERMEDIATE_LIMIT + giftAidDonations);
  const personalAllowance = canTransferMarriageAllowance
    ? transferredPersonalAllowance
    : fullPersonalAllowance;

  // The allowance is set against non-savings income first, then savings, then dividends.
  const allowanceOnNonSavings = Math.min(personalAllowance, nonSavingsIncome);
  const allowanceOnSavings = Math.min(personalAllowance - allowanceOnNonSavings, savingsInterest);
  const allowanceOnDividends = Math.min(
    personalAllowance - allowanceOnNonSavings - allowanceOnSavings,
    dividendIncome,
  );

  const taxableNonSavings = round2(nonSavingsIncome - allowanceOnNonSavings);
  const taxableSavings = round2(savingsInterest - allowanceOnSavings);
  const taxableDividends = round2(dividendIncome - allowanceOnDividends);
  const taxableIncome = round2(taxableNonSavings + taxableSavings + taxableDividends);

  // Gift Aid donations extend the basic and higher rate bands by the gross donation.
  const basicRateLimit = BASIC_RATE_LIMIT + giftAidDonations;
  const higherRateLimit = HIGHER_RATE_LIMIT + giftAidDonations;

  const nonSavingsTax = scottishTaxpayer
    ? scottishIncomeTax(taxableNonSavings, giftAidDonations)
    : round2(
        taxSlice(taxableNonSavings, 0, basicRateLimit, higherRateLimit, {
          basic: BASIC_RATE,
          higher: HIGHER_RATE,
          additional: ADDITIONAL_RATE,
        }),
      );

  // The starting rate for savings is reduced £1 for £1 by non-savings income above the allowance.
  const startingRateForSavings = Math.max(
    0,
    Math.min(STARTING_RATE_FOR_SAVINGS, STARTING_RATE_FOR_SAVINGS - taxableNonSavings),
  );
  const personalSavingsAllowance =
    taxableIncome <= basicRateLimit
      ? PSA_BASIC_RATE_TAXPAYER
      : taxableIncome <= higherRateLimit
        ? PSA_HIGHER_RATE_TAXPAYER
        : 0;
  const savingsAtZeroRate = Math.min(
    taxableSavings,
    startingRateForSavings + personalSavingsAllowance,
  );
  const savingsTax = round2(
    taxSlice(
      taxableSavings - savingsAtZeroRate,
      taxableNonSavings + savingsAtZeroRate,
      basicRateLimit,
      higherRateLimit,
      { basic: BASIC_RATE, higher: HIGHER_RATE, additional: ADDITIONAL_RATE },
    ),
  );

  const dividendAllowance = Math.min(DIVIDEND_ALLOWANCE, taxableDividends);
  const dividendTax = round2(
    taxSlice(
      taxableDividends - dividendAllowance,
      taxableNonSavings + taxableSavings + dividendAllowance,
      basicRateLimit,
      higherRateLimit,
      {
        basic: DIVIDEND_BASIC_RATE,
        higher: DIVIDEND_HIGHER_RATE,
        additional: DIVIDEND_ADDITIONAL_RATE,
      },
    ),
  );

  const incomeTax = round2(nonSavingsTax + savingsTax + dividendTax);
  // The recipient must not pay tax above the basic rate (the intermediate rate in Scotland).
  const canReceiveMarriageAllowance =
    marriageAllowance === 'receive' &&
    taxableIncome <= basicRateLimit &&
    (!scottishTaxpayer || taxableNonSavings <= SCOTTISH_INTERMEDIATE_LIMIT + giftAidDonations);
  const marriageAllowanceReduction = canReceiveMarriageAllowance
    ? round2(Math.min(incomeTax, MARRIAGE_ALLOWANCE_TRANSFER * BASIC_RATE))
    : 0;
  // National Insurance is due on salary and bonus; benefits in kind are charged to the employer.
  const nationalInsurance = ukNationalInsurance(salary + bonus);
  const class4NationalInsurance = ukClass4NationalInsurance(selfEmploymentIncome, salary + bonus);
  const class2NationalInsurance = input.voluntaryClass2
    ? ukVoluntaryClass2(selfEmploymentIncome)
    : 0;
  // Student loan repayments are deducted from earnings (and other non-savings income), excluding benefits in kind.
  const studentLoanRepayment = ukStudentLoanRepayment(
    salary + bonus + otherNonSavingsIncome,
    studentLoanPlan,
  );

  const totalTaxLiability = round2(
    incomeTax -
      marriageAllowanceReduction +
      nationalInsurance +
      class4NationalInsurance +
      class2NationalInsurance +
      studentLoanRepayment,
  );

  return {
    country: 'uk',
    currency: 'GBP',
    grossIncome,
    standardDeduction: personalAllowance,
    taxableIncome,
    incomeTax,
    taxCredits: marriageAllowanceReduction,
    totalTaxLiability,
    effectiveTaxRate: grossIncome > 0 ? (totalTaxLiability / grossIncome) * 100 : 0,
    uk: {
      employmentIncome,
      otherNonSavingsIncome,
      savingsInterest,
      dividendIncome,
      pensionRelief,
      giftAidDonations,
      adjustedNetIncome,
      personalAllowance,
      startingRateForSavings,
      personalSavingsAllowance,
      dividendAllowance,
      basicRateLimit,
      scottishTaxpayer,
      nonSavingsTax,
      savingsTax,
      dividendTax,
      marriageAllowanceReduction,
      nationalInsurance,
      class4NationalInsurance,
      class2NationalInsurance,
      studentLoanRepayment,
      netIncome: round2(grossIncome - totalTaxLiability),
    },
  };
}
