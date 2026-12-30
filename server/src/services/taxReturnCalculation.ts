import { compareRegimes } from '@tax-break/tax-engine';
import type {
  AssessmentYear,
  AssessmentYearConfig,
  RegimeComparisonResult,
  TaxCalculationInput,
} from '@tax-break/tax-engine';
import { ValidationError, validateTaxCalculationInput } from '../validation';

function assertFiniteResult(value: unknown, path: string): void {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new ValidationError(`Calculated tax result contains a non-finite value at ${path}`);
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, nestedValue] of Object.entries(value)) {
      assertFiniteResult(nestedValue, `${path}.${key}`);
    }
  }
}

export function recalculateTaxReturn(
  input: unknown,
  configForYear: (year: AssessmentYear) => AssessmentYearConfig,
): { input: TaxCalculationInput; result: RegimeComparisonResult } {
  const validatedInput = validateTaxCalculationInput(input);
  const result = compareRegimes(validatedInput, configForYear(validatedInput.assessmentYear));
  assertFiniteResult(result, 'result');
  return {
    input: validatedInput,
    result,
  };
}
