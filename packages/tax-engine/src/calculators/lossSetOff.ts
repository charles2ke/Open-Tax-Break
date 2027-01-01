import { AssessmentYear, LossEntry, LossKind, LossSetOffBreakdown, LossSetOffEntry } from '../types';

/** Years a loss can be carried forward after the year it was incurred in. */
export const LOSS_CARRY_FORWARD_YEARS: Record<LossKind, number> = {
  business: 8,
  speculative: 4,
  shortTermCapital: 8,
  longTermCapital: 8,
  houseProperty: 8,
};

/** Income by head after the set-off. */
export interface IncomeHeads {
  houseProperty: number;
  otherSources: number;
  business: number;
  speculative: number;
  equitySTCG: number;
  otherSTCG: number;
  equityLTCG: number;
  otherLTCG: number;
}

export interface LossSetOffInput {
  heads: IncomeHeads;
  shortTermLoss: number;
  longTermLoss: number;
  /** House property loss above the annual cap, which can only be carried forward. */
  excessHousePropertyLoss: number;
  /** Salary after its standard deduction, available for house-property loss set-off. */
  salaryAfterStandardDeduction?: number;
  /** Pre-115BBH VDA income, available for house-property loss set-off. */
  ordinaryVda?: number;
  broughtForward: LossEntry[];
  assessmentYear: AssessmentYear;
}

type Head = keyof IncomeHeads | 'salary' | 'ordinaryVda';

/** Capital gains are reduced highest rate first. */
const SHORT_TERM_TARGETS: Head[] = ['otherSTCG', 'equitySTCG', 'otherLTCG', 'equityLTCG'];
const LONG_TERM_TARGETS: Head[] = ['otherLTCG', 'equityLTCG'];

/** Heads a brought-forward loss can be set off against. */
const BROUGHT_FORWARD_TARGETS: Record<LossKind, Head[]> = {
  business: ['business', 'speculative'],
  speculative: ['speculative'],
  shortTermCapital: SHORT_TERM_TARGETS,
  longTermCapital: LONG_TERM_TARGETS,
  houseProperty: ['houseProperty'],
};

function startYear(financialYear: string): number {
  return Number(financialYear.slice(2, 6));
}

/**
 * Applies the Income-tax Act's set-off rules (Sections 70 to 74) and works out what can be carried
 * forward. A current-year business loss can be set off against any head except salary; speculative
 * losses only against speculative profit; long-term capital losses only against long-term gains.
 * Carry-forward assumes the return is filed by the due date.
 */
export function applyLossSetOff(input: LossSetOffInput): {
  heads: IncomeHeads;
  salaryAfterSetOff: number;
  ordinaryVdaAfterSetOff: number;
  breakdown: LossSetOffBreakdown;
} {
  const heads = {
    ...input.heads,
    salary: Math.max(0, input.salaryAfterStandardDeduction ?? 0),
    ordinaryVda: Math.max(0, input.ordinaryVda ?? 0),
  };
  const currentYear: LossSetOffEntry[] = [];
  const broughtForward: LossSetOffEntry[] = [];
  const carryForward: LossEntry[] = [];
  const expired: LossEntry[] = [];
  const year = startYear(input.assessmentYear);

  const absorb = (
    loss: number,
    targets: Head[],
    kind: LossKind,
    incurredIn: string,
    log: LossSetOffEntry[],
  ): number => {
    let remaining = loss;
    for (const head of targets) {
      const amount = Math.min(remaining, Math.max(0, heads[head]));
      if (amount <= 0) continue;
      heads[head] -= amount;
      remaining -= amount;
      log.push({ kind, incurredIn, against: head, amount });
    }
    return remaining;
  };

  const useCurrentYearLoss = (loss: number, kind: LossKind, targets: Head[]) => {
    const remaining = absorb(loss, targets, kind, input.assessmentYear, currentYear);
    if (remaining > 0) {
      carryForward.push({ incurredIn: input.assessmentYear, kind, amount: remaining });
    }
  };

  const speculativeLoss = Math.max(0, -heads.speculative);
  heads.speculative = Math.max(0, heads.speculative);
  const businessLoss = Math.max(0, -heads.business);
  heads.business = Math.max(0, heads.business);
  const houseLoss = Math.max(0, -heads.houseProperty);
  heads.houseProperty = Math.max(0, heads.houseProperty);

  useCurrentYearLoss(Math.max(0, input.shortTermLoss), 'shortTermCapital', SHORT_TERM_TARGETS);
  useCurrentYearLoss(Math.max(0, input.longTermLoss), 'longTermCapital', LONG_TERM_TARGETS);
  useCurrentYearLoss(speculativeLoss, 'speculative', ['speculative']);
  useCurrentYearLoss(businessLoss, 'business', [
    'speculative',
    'otherSources',
    'houseProperty',
    'ordinaryVda',
    ...SHORT_TERM_TARGETS,
  ]);
  const remainingHouseLoss =
    absorb(
      houseLoss,
      ['salary', 'otherSources', 'business', 'speculative', 'ordinaryVda', ...SHORT_TERM_TARGETS],
      'houseProperty',
      input.assessmentYear,
      currentYear,
    ) + Math.max(0, input.excessHousePropertyLoss);
  if (remainingHouseLoss > 0) {
    carryForward.push({
      incurredIn: input.assessmentYear,
      kind: 'houseProperty',
      amount: remainingHouseLoss,
    });
  }

  const earlierLosses = input.broughtForward
    .filter((entry) => entry.amount > 0 && startYear(entry.incurredIn) < year)
    .sort((a, b) => startYear(a.incurredIn) - startYear(b.incurredIn));
  for (const entry of earlierLosses) {
    const age = year - startYear(entry.incurredIn);
    const limit = LOSS_CARRY_FORWARD_YEARS[entry.kind];
    if (age > limit) {
      expired.push(entry);
      continue;
    }
    const remaining = absorb(
      entry.amount,
      BROUGHT_FORWARD_TARGETS[entry.kind],
      entry.kind,
      entry.incurredIn,
      broughtForward,
    );
    if (remaining <= 0) continue;
    (age === limit ? expired : carryForward).push({ ...entry, amount: remaining });
  }

  carryForward.sort((a, b) => startYear(a.incurredIn) - startYear(b.incurredIn));
  const { salary, ordinaryVda, ...incomeHeads } = heads;
  return {
    heads: incomeHeads,
    salaryAfterSetOff: salary,
    ordinaryVdaAfterSetOff: ordinaryVda,
    breakdown: { currentYear, broughtForward, carryForward, expired },
  };
}
