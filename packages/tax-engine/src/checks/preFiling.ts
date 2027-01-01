import { presumptiveLimit } from '../calculators/business';
import { getConfig } from '../config';
import { AssessmentYearConfig, RegimeComparisonResult, TaxCalculationInput } from '../types';
import { reconcile, ReconciliationSources } from './reconciliation';

export interface PreFilingIssue {
  id: string;
  severity: 'warning' | 'info';
  message: string;
}

/** Savings below this are not worth raising as a regime choice, in rupees. */
const MATERIAL_SAVING = 100;
/** The new regime became the default from FY 2023-24 (AY 2024-25). */
const NEW_REGIME_DEFAULT_FROM = 'FY2023-24';

function rupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function hasBusinessActivity(input: TaxCalculationInput): boolean {
  const business = input.businessIncome;
  return (
    input.otherIncomeSources?.hasBusinessOrProfessionIncome === true ||
    business?.hasTradingActivity === true ||
    (business?.presumptive?.digitalReceipts ?? 0) > 0 ||
    (business?.presumptive?.cashReceipts ?? 0) > 0 ||
    [
      business?.regularProfitOrLoss,
      business?.fnoProfitOrLoss,
      business?.intradayProfitOrLoss,
    ].some((amount) => Boolean(amount))
  );
}

/**
 * Reviews a calculation before it is exported or e-filed: deductions above their limits, figures
 * that contradict each other, the regime choice, and mismatches with imported statements.
 */
export function runPreFilingChecks(
  input: TaxCalculationInput,
  result: RegimeComparisonResult,
  sources: ReconciliationSources = {},
  configOverride?: AssessmentYearConfig | null,
): PreFilingIssue[] {
  const issues: PreFilingIssue[] = [];
  const add = (id: string, severity: PreFilingIssue['severity'], message: string) =>
    issues.push({ id, severity, message });
  // undefined preserves the historical bundled-config behavior for existing callers.
  // null explicitly means "this snapshot had no exact effective configuration".
  const config = configOverride === null
    ? undefined
    : (configOverride ?? getConfig(input.assessmentYear));
  const deductions = input.deductions;
  const recommended = result[result.recommendedRegime];

  const section80C = deductions?.section80C ?? 0;
  if (config && section80C > config.section80C.cap) {
    add('80c-cap', 'info', `Only ${rupees(config.section80C.cap)} of the ${rupees(section80C)} entered under Section 80C counts.`);
  }
  const section80CCD1B = deductions?.section80CCD1B ?? 0;
  if (config && section80CCD1B > config.section80CCD1B.cap) {
    add('80ccd1b-cap', 'info', `Only ${rupees(config.section80CCD1B.cap)} of the ${rupees(section80CCD1B)} entered under Section 80CCD(1B) counts.`);
  }
  const claimed =
    section80C +
    section80CCD1B +
    (deductions?.section80D?.selfAndFamilyPremium ?? 0) +
    (deductions?.section80D?.parentsPremium ?? 0) +
    (deductions?.section80E ?? 0) +
    (deductions?.section80G ?? 0);
  if (claimed > 0 && result.recommendedRegime === 'new') {
    add('deductions-unused', 'info', 'The new regime is cheaper even though it ignores the deductions you entered. They are only used if you file under the old regime.');
  }
  if (result.savings >= MATERIAL_SAVING) {
    const hasBusiness = hasBusinessActivity(input);
    const newRegimeIsDefault = input.assessmentYear >= NEW_REGIME_DEFAULT_FROM;
    add(
      'regime-choice',
      'info',
      `Choosing the ${result.recommendedRegime} regime saves ${rupees(result.savings)}.` +
        (result.recommendedRegime === 'old' && newRegimeIsDefault
          ? hasBusiness
            ? ' With business income, opting out of the new regime needs Form 10-IEA by the due date; you can re-enter the new regime only once.'
            : ' The new regime is the default, so select the old regime in the return and file by the due date.'
          : ''),
    );
  }

  const salary = input.salary;
  if (salary && salary.hraReceived > 0 && salary.rentPaid === 0) {
    add('hra-no-rent', 'info', 'HRA is entered without any rent, so no HRA exemption is claimed.');
  }
  if (input.taxpayerType === 'huf' && recommended.taxableSalaryIncome > 0) {
    add('huf-salary', 'warning', 'A Hindu Undivided Family cannot have salary income.');
  }

  const presumptive = input.businessIncome?.presumptive;
  if (presumptive) {
    const { limit, exceeded } = presumptiveLimit(presumptive, input.assessmentYear);
    if (exceeded) {
      add('presumptive-limit', 'warning', `Receipts are above the ${rupees(limit)} limit of Section ${presumptive.scheme}, so the presumptive scheme is not available.`);
    }
    if ((input.residency ?? 'resident') === 'nonResident') {
      add('presumptive-residency', 'warning', `Section ${presumptive.scheme} is only available to residents.`);
    }
    if (presumptive.scheme === '44ADA' && input.taxpayerType === 'huf') {
      add('presumptive-huf', 'warning', 'Section 44ADA is not available to a Hindu Undivided Family.');
    }
  }

  const vda = recommended.vda;
  if (vda && vda.tdsDifference < 0) {
    add('vda-tds', 'warning', `TDS on crypto sales is ${rupees(-vda.tdsDifference)} below 1% of the sale value. Check the exchange statement and Form 26AS.`);
  } else if (vda && vda.tdsDifference > 0) {
    add('vda-tds', 'info', `TDS on crypto sales is ${rupees(vda.tdsDifference)} above 1% of the sale value. Check that the sale value is complete.`);
  }
  if (vda && vda.disallowedLosses > 0) {
    add('vda-loss', 'info', `Crypto losses of ${rupees(vda.disallowedLosses)} cannot be set off or carried forward.`);
  }
  if ((input.vda?.tdsDeducted ?? 0) > (input.taxAlreadyPaid ?? 0)) {
    add('vda-tds-credit', 'warning', 'The TDS on crypto sales is not included in the tax already paid.');
  }

  const foreignTaxPaid = (input.foreignIncome ?? []).some((entry) => (entry.taxPaid ?? 0) > 0);
  if (foreignTaxPaid && (input.residency ?? 'resident') === 'resident') {
    add('form-67', 'info', 'File Form 67 to claim the foreign tax credit.');
  }
  const esopHasGains =
    (input.esopRsu?.shortTermGain ?? 0) > 0 || (input.esopRsu?.longTermGain ?? 0) > 0;
  const hasForeignEsop =
    input.esopRsu?.gainSource === 'foreign' &&
    ((input.esopRsu.perquisiteValue ?? 0) > 0 || esopHasGains);
  if (input.esopRsu?.gainSource === undefined && esopHasGains) {
    add(
      'esop-gain-source',
      'warning',
      'Employer-share gains have no source selected. They are conservatively assumed to be Indian unlisted shares; select foreign shares if applicable.',
    );
  }
  if (
    (input.residency ?? 'resident') === 'resident' &&
    (input.foreignAssets ?? []).length === 0 &&
    ((input.foreignIncome ?? []).length > 0 ||
      hasForeignEsop ||
      (input.esopRsu?.gainSource === undefined && esopHasGains))
  ) {
    add('schedule-fa', 'warning', 'Foreign income or employer shares are entered but no foreign asset. Verify whether assets were held during the Schedule FA calendar reporting period and report any required assets.');
  }
  if (
    input.esopRsu?.gainSource === 'indianUnlisted' &&
    (input.esopRsu.perquisiteValue ?? 0) > 0
  ) {
    add(
      'esop-unlisted-holding',
      'warning',
      'Unlisted employer-share vesting or exercise is entered. Verify whether shares were held during the relevant return period and disclose them if required.',
    );
  }

  if ((recommended.losses?.carryForward.length ?? 0) > 0) {
    add('loss-due-date', 'info', 'Losses other than house property are carried forward only if the return is filed by the due date.');
  }
  for (const entry of recommended.losses?.expired ?? []) {
    add(`loss-expired-${entry.kind}-${entry.incurredIn}`, 'info', `A loss of ${rupees(entry.amount)} from ${entry.incurredIn} can no longer be carried forward.`);
  }

  for (const mismatch of reconcile(input, sources)) {
    add(
      `mismatch-${mismatch.source}-${mismatch.field}`,
      mismatch.severity,
      `${mismatch.message} Entered ${rupees(mismatch.entered)}, reported ${rupees(mismatch.reported)}.`,
    );
  }
  return issues;
}
