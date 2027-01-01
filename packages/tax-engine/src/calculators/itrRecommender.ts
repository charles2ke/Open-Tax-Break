import {
  ItrForm,
  ItrRecommendation,
  ItrRecommenderInput,
  TaxBreakdown,
  TaxCalculationInput,
} from '../types';
import { presumptiveLimit } from './business';

const ITR1_INCOME_LIMIT = 5000000;

/** Derives the form-selection facts from a calculation, so every caller applies the same rules. */
export function buildItrRecommenderInput(
  input: TaxCalculationInput,
  breakdown: TaxBreakdown,
): ItrRecommenderInput {
  const declared = input.otherIncomeSources;
  const business = input.businessIncome;
  const presumptive = business?.presumptive;
  const hasPresumptive =
    (presumptive?.digitalReceipts ?? 0) > 0 || (presumptive?.cashReceipts ?? 0) > 0;
  const detailedPresumptiveEligible =
    presumptive !== undefined &&
    hasPresumptive &&
    !presumptiveLimit(presumptive, input.assessmentYear).exceeded &&
    (declared?.isResidentIndividual ?? true) &&
    (input.residency ?? 'resident') !== 'nonResident' &&
    !(presumptive.scheme === '44ADA' && (input.taxpayerType === 'huf' || declared?.isHuf === true));
  const hasOtherBusiness =
    business?.hasTradingActivity === true ||
    [
      business?.regularProfitOrLoss,
      business?.fnoProfitOrLoss,
      business?.intradayProfitOrLoss,
    ].some((amount) => Boolean(amount));
  const gains = input.capitalGains;
  const esop = input.esopRsu;
  const hasVda =
    (input.vda?.gains ?? 0) > 0 ||
    (input.vda?.losses ?? 0) > 0 ||
    (input.vda?.saleConsideration ?? 0) > 0 ||
    (input.vda?.tdsDeducted ?? 0) > 0;
  const vdaGains = breakdown.vda?.tax ? breakdown.vda.taxableGains : 0;
  const carriedLosses = breakdown.losses?.carryForward ?? [];

  return {
    ...declared,
    hasSalaryIncome: (declared?.hasSalaryIncome ?? false) || breakdown.taxableSalaryIncome > 0,
    hasSingleHouseProperty:
      (declared?.hasSingleHouseProperty ?? false) || Boolean(input.houseProperty),
    hasCapitalGains:
      (declared?.hasCapitalGains ?? false) ||
      hasVda ||
      Object.values(gains ?? {}).some((amount) => (amount ?? 0) > 0) ||
      (esop?.shortTermGain ?? 0) > 0 ||
      (esop?.longTermGain ?? 0) > 0,
    hasBusinessOrProfessionIncome:
      (declared?.hasBusinessOrProfessionIncome ?? false) || hasPresumptive || hasOtherBusiness,
    hasBusinessLossesToCarryForward:
      (declared?.hasBusinessLossesToCarryForward ?? false) ||
      carriedLosses.some((entry) => entry.kind === 'business' || entry.kind === 'speculative'),
    isPresumptiveTaxationScheme:
      !hasOtherBusiness &&
      !(
        declared?.hasBusinessOrProfessionIncome && declared.isPresumptiveTaxationScheme === false
      ) &&
      (presumptive
        ? detailedPresumptiveEligible
        : (declared?.isPresumptiveTaxationScheme ?? false)),
    hasForeignAssetsOrIncome:
      (declared?.hasForeignAssetsOrIncome ?? false) ||
      (input.foreignIncome?.length ?? 0) > 0 ||
      (input.foreignAssets?.length ?? 0) > 0 ||
      (esop?.gainSource === 'foreign' && (esop.perquisiteValue ?? 0) > 0),
    hasUnlistedEquityShares:
      (declared?.hasUnlistedEquityShares ?? false) ||
      (esop?.gainSource === 'indianUnlisted' && (esop.perquisiteValue ?? 0) > 0),
    hasLossesToCarryForward:
      (declared?.hasLossesToCarryForward ?? false) ||
      (declared?.hasBusinessLossesToCarryForward ?? false) ||
      (input.broughtForwardLosses?.length ?? 0) > 0 ||
      carriedLosses.length > 0,
    isHuf: (declared?.isHuf ?? false) || input.taxpayerType === 'huf',
    isResidentIndividual:
      (declared?.isResidentIndividual ?? true) &&
      (input.residency ?? 'resident') === 'resident',
    totalIncome: Math.max(
      declared?.totalIncome ?? 0,
      breakdown.taxableIncome +
        breakdown.capitalGains.totalCapitalGainsIncome -
        breakdown.capitalGains.otherSTCGAddedToIncome +
        vdaGains,
    ),
  };
}

/**
 * Recommends the applicable Income Tax Return (ITR) form for a resident individual based on a
 * simplified set of eligibility rules. This is indicative only - always confirm the correct
 * form using the official e-filing utility or a tax professional.
 */
export function recommendItrForm(input: ItrRecommenderInput): ItrRecommendation {
  const reasons: string[] = [];

  if (input.hasBusinessLossesToCarryForward) {
    reasons.push(
      'Business or speculative losses remaining after set-off require ITR-3 to carry forward.',
    );
    return { recommendedForm: 'ITR-3', reasons };
  }

  const isResident = input.isResidentIndividual ?? true;
  const totalIncome = input.totalIncome ?? 0;

  if (input.hasBusinessOrProfessionIncome && !input.isPresumptiveTaxationScheme) {
    reasons.push('Business/profession income without presumptive taxation requires ITR-3.');
    return { recommendedForm: 'ITR-3', reasons };
  }

  if (input.hasBusinessOrProfessionIncome && input.isPresumptiveTaxationScheme) {
    reasons.push(
      'Business/profession income under the presumptive taxation scheme (Sections 44AD/44ADA/44AE) is reported in ITR-4.',
    );
    if (input.hasCapitalGains) {
      reasons.push(
        'ITR-4 does not support capital gains reporting; ITR-3 is required if capital gains are present alongside presumptive income.',
      );
      return { recommendedForm: 'ITR-3', reasons };
    }
    if (
      !isResident ||
      input.hasForeignAssetsOrIncome ||
      input.isCompanyDirector ||
      input.hasUnlistedEquityShares ||
      input.hasLossesToCarryForward ||
      totalIncome > ITR1_INCOME_LIMIT
    ) {
      reasons.push(
        'ITR-4 is not available to non-residents or RNOR, company directors, holders of unlisted shares, or those with foreign assets/income, losses to carry forward or income above ₹50,00,000; ITR-3 is required.',
      );
      return { recommendedForm: 'ITR-3', reasons };
    }
    return { recommendedForm: 'ITR-4', reasons };
  }

  if (
    !isResident ||
    input.hasForeignAssetsOrIncome ||
    input.isCompanyDirector ||
    input.hasUnlistedEquityShares
  ) {
    reasons.push(
      'Non-residents, company directors, holders of unlisted equity shares, or those with foreign assets/income must file ITR-2.',
    );
    return { recommendedForm: 'ITR-2', reasons };
  }

  if (input.isHuf) {
    reasons.push('A Hindu Undivided Family without business income files ITR-2.');
    return { recommendedForm: 'ITR-2', reasons };
  }

  if (input.hasLossesToCarryForward) {
    reasons.push('Brought-forward losses or losses to carry forward require ITR-2.');
    return { recommendedForm: 'ITR-2', reasons };
  }

  if (input.hasCapitalGains) {
    reasons.push('Capital gains income requires ITR-2 (or ITR-3 if business income is present).');
    return { recommendedForm: 'ITR-2', reasons };
  }

  if (input.hasMultipleHouseProperties) {
    reasons.push('Income from more than one house property requires ITR-2.');
    return { recommendedForm: 'ITR-2', reasons };
  }

  if (totalIncome > ITR1_INCOME_LIMIT) {
    reasons.push('Total income above ₹50,00,000 requires ITR-2.');
    return { recommendedForm: 'ITR-2', reasons };
  }

  const form: ItrForm = 'ITR-1';
  reasons.push(
    'Income limited to salary/pension, one house property, and other sources (interest, dividends) under ₹50,00,000 qualifies for ITR-1 (Sahaj).',
  );
  return { recommendedForm: form, reasons };
}
