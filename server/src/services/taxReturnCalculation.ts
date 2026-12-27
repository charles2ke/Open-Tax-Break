import { compareRegimes } from '@tax-break/tax-engine';
import type {
  AssessmentYear,
  AssessmentYearConfig,
  RegimeComparisonResult,
  TaxCalculationInput,
} from '@tax-break/tax-engine';
import { validateTaxCalculationInput } from '../validation';

export function recalculateTaxReturn(
  input: unknown,
  configForYear: (year: AssessmentYear) => AssessmentYearConfig,
): { input: TaxCalculationInput; result: RegimeComparisonResult } {
  const validatedInput = validateTaxCalculationInput(input);
  return {
    input: validatedInput,
    result: compareRegimes(validatedInput, configForYear(validatedInput.assessmentYear)),
  };
}
