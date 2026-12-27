import { compareRegimes, getConfig } from '@tax-break/tax-engine';
import { describe, expect, it } from 'vitest';
import { recalculateTaxReturn } from '../src/services/taxReturnCalculation';

const input = {
  assessmentYear: 'FY2026-27',
  ageCategory: 'below60' as const,
  salary: { basic: 1_500_000 },
};

describe('recalculateTaxReturn', () => {
  it('validates input and calculates the result with the effective year configuration', () => {
    const config = getConfig('FY2026-27');
    expect(recalculateTaxReturn(input, () => config)).toEqual({
      input,
      result: compareRegimes(input, config),
    });
  });

  it('rejects invalid client-supplied calculation input', () => {
    expect(() => recalculateTaxReturn({ ...input, ageCategory: 'invalid' }, getConfig)).toThrow(
      'ageCategory',
    );
  });

  it('validates ITR recommendation fields stored with the tax input', () => {
    expect(() =>
      recalculateTaxReturn({ ...input, otherIncomeSources: { hasSalaryIncome: 'yes' } }, getConfig),
    ).toThrow('hasSalaryIncome');
  });
});
