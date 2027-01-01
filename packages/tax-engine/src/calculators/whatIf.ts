import { getConfig } from '../config';
import {
  AssessmentYearConfig,
  InternationalTaxCalculationInput,
  TaxCalculationInput,
} from '../types';
import { compareRegimes } from './compare';
import { calculateInternationalTax } from './international';

export interface MarginalRatePoint {
  /** Income added on top of the amounts entered. */
  extraIncome: number;
  /** Tax on the next step of income, in percent. */
  oldRegimeRate: number;
  newRegimeRate: number;
}

/**
 * Marginal tax rate at each step of additional slab-rate income. Steps that cross the 87A rebate
 * or a surcharge threshold can exceed the slab rate.
 */
export function calculateMarginalRates(
  input: TaxCalculationInput,
  stepSize = 100000,
  steps = 20,
  configOverride?: AssessmentYearConfig,
): MarginalRatePoint[] {
  const taxAt = (extraIncome: number) =>
    compareRegimes(
      {
        ...input,
        otherIncome: {
          ...input.otherIncome,
          otherIncome: (input.otherIncome?.otherIncome ?? 0) + extraIncome,
        },
      },
      configOverride,
    );
  const points: MarginalRatePoint[] = [];
  let current = taxAt(0);
  for (let step = 0; step < steps; step += 1) {
    const next = taxAt((step + 1) * stepSize);
    points.push({
      extraIncome: step * stepSize,
      oldRegimeRate:
        ((next.old.totalTaxLiability - current.old.totalTaxLiability) / stepSize) * 100,
      newRegimeRate:
        ((next.new.totalTaxLiability - current.new.totalTaxLiability) / stepSize) * 100,
    });
    current = next;
  }
  return points;
}

export interface ContributionOption {
  id: 'section80C' | 'section80CCD1B' | 'section80D';
  label: string;
  /** Amount that can still be added before the limit is reached. */
  remaining: number;
  /** Old-regime tax saved by using all of `remaining`. */
  oldRegimeSaving: number;
  /** Old-regime tax saved per rupee contributed. */
  savingPerRupee: number;
}

export interface ContributionPlan {
  options: ContributionOption[];
  /** Total of every remaining amount. */
  totalContribution: number;
  /** Tax with the best regime today, and after making every contribution. */
  taxNow: number;
  taxAfter: number;
  regimeAfter: 'old' | 'new';
  /**
   * Fall in the tax actually payable. It is 0 when the new regime stays cheaper, because that
   * regime allows none of these deductions.
   */
  netSaving: number;
}

/** Works out how much tax the unused 80C, NPS and health-insurance limits would save. */
export function planContributions(
  input: TaxCalculationInput,
  configOverride?: AssessmentYearConfig,
): ContributionPlan {
  const config = configOverride ?? getConfig(input.assessmentYear);
  const current = compareRegimes(input, configOverride);
  const deductions = input.deductions ?? {};
  const section80D = deductions.section80D ?? {};
  const isHuf = input.taxpayerType === 'huf';
  const selfCap = section80D.selfSenior || (isHuf && section80D.parentsSenior)
    ? config.section80D.selfAndFamilySeniorCap
    : config.section80D.selfAndFamilyCap;

  const room = {
    section80C: Math.max(0, config.section80C.cap - (deductions.section80C ?? 0)),
    section80CCD1B: isHuf
      ? 0
      : Math.max(0, config.section80CCD1B.cap - (deductions.section80CCD1B ?? 0)),
    section80D: Math.max(
      0,
      selfCap - Math.max(0, section80D.selfAndFamilyPremium ?? 0) -
        (isHuf ? Math.max(0, section80D.parentsPremium ?? 0) : 0),
    ),
  };
  const withExtra = (extra: Partial<typeof room>): TaxCalculationInput => ({
    ...input,
    deductions: {
      ...deductions,
      section80C: (deductions.section80C ?? 0) + (extra.section80C ?? 0),
      section80CCD1B: (deductions.section80CCD1B ?? 0) + (extra.section80CCD1B ?? 0),
      section80D: {
        ...section80D,
        selfAndFamilyPremium: (section80D.selfAndFamilyPremium ?? 0) + (extra.section80D ?? 0),
      },
    },
  });

  const labels: Record<ContributionOption['id'], string> = {
    section80C: 'Section 80C (PPF, ELSS, EPF, life insurance)',
    section80CCD1B: 'Section 80CCD(1B) (NPS)',
    section80D: isHuf
      ? 'Section 80D (HUF members’ health insurance)'
      : 'Section 80D (own and family health insurance)',
  };
  const options = (Object.keys(room) as ContributionOption['id'][])
    .filter((id) => room[id] > 0)
    .map((id) => {
      const after = compareRegimes(withExtra({ [id]: room[id] }), configOverride);
      const oldRegimeSaving = current.old.totalTaxLiability - after.old.totalTaxLiability;
      return {
        id,
        label: labels[id],
        remaining: room[id],
        oldRegimeSaving,
        savingPerRupee: oldRegimeSaving / room[id],
      };
    });

  const after = compareRegimes(withExtra(room), configOverride);
  const taxNow = current[current.recommendedRegime].totalTaxLiability;
  const taxAfter = after[after.recommendedRegime].totalTaxLiability;
  return {
    options,
    totalContribution: options.reduce((total, option) => total + option.remaining, 0),
    taxNow,
    taxAfter,
    regimeAfter: after.recommendedRegime,
    netSaving: Math.max(0, taxNow - taxAfter),
  };
}

/**
 * Tax saved by adding `extra` to the pension (or US retirement account) contributions already
 * entered. Returns undefined for Singapore, whose voluntary top-ups follow different limits.
 */
export function estimatePensionSaving(
  input: InternationalTaxCalculationInput,
  extra: number,
): number | undefined {
  if (input.country === 'singapore' || extra <= 0) return undefined;
  const before = calculateInternationalTax(input).totalTaxLiability;
  const changed: InternationalTaxCalculationInput =
    input.country === 'us'
      ? { ...input, retirementContributions: (input.retirementContributions ?? 0) + extra }
      : { ...input, pensionContributions: (input.pensionContributions ?? 0) + extra };
  return before - calculateInternationalTax(changed).totalTaxLiability;
}
