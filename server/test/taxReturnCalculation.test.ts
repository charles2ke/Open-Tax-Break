import { compareRegimes, getConfig } from '@tax-break/tax-engine';
import { describe, expect, it } from 'vitest';
import { recalculateTaxReturn } from '../src/services/taxReturnCalculation';
import { ValidationError } from '../src/validation';

const input = {
  assessmentYear: 'FY2026-27',
  ageCategory: 'below60' as const,
  salary: {
    basic: 1_500_000,
    hraReceived: 0,
    rentPaid: 0,
    cityType: 'metro' as const,
    lta: 0,
    specialAllowance: 0,
  },
};

describe('recalculateTaxReturn', () => {
  it('validates input and calculates the result with the effective year configuration', () => {
    const config = getConfig('FY2026-27');
    const calculation = recalculateTaxReturn(input, () => config);
    expect(calculation).toEqual({
      input,
      result: compareRegimes(input, config),
    });
    for (const regime of [calculation.result.old, calculation.result.new]) {
      expect(Number.isFinite(regime.grossTotalIncome)).toBe(true);
      expect(Number.isFinite(regime.taxableSalaryIncome)).toBe(true);
      expect(Number.isFinite(regime.hraExemption)).toBe(true);
      expect(Number.isFinite(regime.taxableIncome)).toBe(true);
      expect(Number.isFinite(regime.totalTaxLiability)).toBe(true);
    }
    expect(Number.isFinite(calculation.result.savings)).toBe(true);
  });

  it('rejects invalid client-supplied calculation input', () => {
    expect(() => recalculateTaxReturn({ ...input, ageCategory: 'invalid' }, getConfig)).toThrow(
      'ageCategory',
    );
  });

  it('rejects overflow from individually finite salary values', () => {
    const overflowInput = {
      ...input,
      salary: { ...input.salary, basic: Number.MAX_VALUE, specialAllowance: Number.MAX_VALUE },
    };
    expect(() => recalculateTaxReturn(overflowInput, getConfig)).toThrow(ValidationError);
    expect(() => recalculateTaxReturn(overflowInput, getConfig)).toThrow(
      'Calculated tax result contains a non-finite value',
    );
  });

  it('rejects overflow in a nested breakdown even when tax liabilities are finite', () => {
    const overflowInput = {
      ...input,
      capitalGains: { equitySTCG: Number.MAX_VALUE, equityLTCG: Number.MAX_VALUE },
    };
    const result = compareRegimes(overflowInput, getConfig('FY2026-27'));
    expect(Number.isFinite(result.old.totalTaxLiability)).toBe(true);
    expect(Number.isFinite(result.new.totalTaxLiability)).toBe(true);
    expect(result.old.capitalGains.totalCapitalGainsIncome).toBe(Infinity);
    expect(() => recalculateTaxReturn(overflowInput, getConfig)).toThrow(
      'result.old.capitalGains.totalCapitalGainsIncome',
    );
  });

  it('validates ITR recommendation fields stored with the tax input', () => {
    expect(() =>
      recalculateTaxReturn({ ...input, otherIncomeSources: { hasSalaryIncome: 'yes' } }, getConfig),
    ).toThrow('hasSalaryIncome');
  });

  it('requires every salary field used by the calculator when salary is supplied', () => {
    for (const field of [
      'basic',
      'hraReceived',
      'rentPaid',
      'cityType',
      'lta',
      'specialAllowance',
    ]) {
      expect(() =>
        recalculateTaxReturn(
          { ...input, salary: { ...input.salary, [field]: undefined } },
          getConfig,
        ),
      ).toThrow(`salary.${field}`);
    }
    expect(() =>
      recalculateTaxReturn({ ...input, salary: { basic: 1_500_000 } }, getConfig),
    ).toThrow('salary.hraReceived');
    expect(() => recalculateTaxReturn({ ...input, salary: undefined }, getConfig)).not.toThrow();
  });

  it('rejects invalid senior flags and honors boolean flags for section 80D', () => {
    for (const field of ['selfSenior', 'parentsSenior']) {
      for (const value of ['false', 0, null]) {
        expect(() =>
          recalculateTaxReturn(
            { ...input, deductions: { section80D: { [field]: value } } },
            getConfig,
          ),
        ).toThrow(`deductions.section80D.${field} must be a boolean`);
      }
      const calculate = (flag: boolean | undefined) =>
        recalculateTaxReturn(
          {
            ...input,
            deductions: {
              section80D: {
                selfAndFamilyPremium: 50_000,
                parentsPremium: 50_000,
                [field]: flag,
              },
            },
          },
          getConfig,
        ).result.old.deductionsBreakdown.section80D;
      expect(calculate(undefined)).toBe(50_000);
      expect(calculate(false)).toBe(50_000);
      expect(calculate(true)).toBe(75_000);
    }
  });
});
