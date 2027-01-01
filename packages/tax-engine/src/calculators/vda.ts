import { AssessmentYear, VdaBreakdown, VdaInput } from '../types';

/** Section 115BBH: flat rate on gains from virtual digital assets. */
const VDA_TAX_RATE = 0.3;
/** Section 194S: tax deducted at source on the sale consideration. */
const VDA_TDS_RATE = 0.01;
/** Section 115BBH applies from this financial year. */
const VDA_START_YEAR = 2022;
/** Rounding allowed before a TDS difference is reported, in rupees. */
const TDS_TOLERANCE = 1;

/** Whether the special VDA regime applies; before it, gains are taxed as ordinary income. */
export function vdaRegimeApplies(assessmentYear: AssessmentYear): boolean {
  return Number(assessmentYear.slice(2, 6)) >= VDA_START_YEAR;
}

/**
 * Tax on virtual digital assets. Only the cost of acquisition is deductible, and a loss on one
 * transfer cannot be set off against the gain on another, against other income, or carried
 * forward, so losses are reported but never reduce the tax.
 *
 * The 1% TDS comparison is indicative: Section 194S started on 1 July 2022 and has small-value
 * exemptions, so a difference is a prompt to check the exchange statement, not an error.
 */
export function calculateVda(input: VdaInput | undefined): VdaBreakdown {
  const taxableGains = Math.max(0, input?.gains ?? 0);
  const saleConsideration = Math.max(0, input?.saleConsideration ?? 0);
  const tdsDeducted = Math.max(0, input?.tdsDeducted ?? 0);
  const expectedTds = saleConsideration * VDA_TDS_RATE;
  const tdsDifference = tdsDeducted - expectedTds;

  return {
    taxableGains,
    disallowedLosses: Math.max(0, input?.losses ?? 0),
    tax: taxableGains * VDA_TAX_RATE,
    expectedTds,
    tdsDeducted,
    tdsDifference: Math.abs(tdsDifference) > TDS_TOLERANCE ? tdsDifference : 0,
  };
}
