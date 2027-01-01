import { describe, expect, it } from 'vitest';
import { compareRegimes } from '../src/calculators/compare';
import { generateItrJson, itrAssessmentYear, ItrJsonError } from '../src/generators/itrJson';
import { TaxCalculationInput } from '../src/types';

const INPUT: TaxCalculationInput = {
  assessmentYear: 'FY2025-26',
  ageCategory: 'below60',
  salary: {
    basic: 900000,
    hraReceived: 360000,
    rentPaid: 300000,
    cityType: 'metro',
    lta: 0,
    specialAllowance: 240000,
  },
  otherIncome: { savingsInterest: 8000, otherInterest: 22000 },
  deductions: { section80C: 150000, section80CCD1B: 50000 },
  taxAlreadyPaid: 120000,
};

const TAXPAYER = {
  pan: 'abcde1234f',
  firstName: 'Asha',
  lastName: 'Kumar',
  dateOfBirth: '1990-04-15',
  place: 'Bengaluru',
};

function build(overrides: Partial<Parameters<typeof generateItrJson>[0]> = {}) {
  const result = compareRegimes(INPUT);
  return generateItrJson({
    form: 'ITR-1',
    assessmentYear: 'FY2025-26',
    input: INPUT,
    result,
    taxpayer: TAXPAYER,
    taxesPaidBreakdown: { tds: 120000 },
    createdAt: new Date('2026-07-01T10:00:00Z'),
    ...overrides,
  });
}

/** Reads a nested section of the generated document without widening everything to `any`. */
function section(json: Record<string, unknown>, path: string): Record<string, unknown> {
  return path
    .split('.')
    .reduce<Record<string, unknown>>(
      (acc, key) => acc[key] as Record<string, unknown>,
      json,
    );
}

describe('itrAssessmentYear', () => {
  it('converts a financial year to the ITD assessment year', () => {
    expect(itrAssessmentYear('FY2025-26')).toBe('2026');
    expect(itrAssessmentYear('FY2021-22')).toBe('2022');
  });
});

describe('generateItrJson', () => {
  it('wraps the return in the ITR/ITR1 envelope with form metadata', () => {
    const json = build();

    expect(section(json, 'ITR.ITR1.Form_ITR1')).toMatchObject({
      FormName: 'ITR1',
      Description: 'Sahaj',
      AssessmentYear: '2026',
    });
    expect(section(json, 'ITR.ITR1.CreationInfo').JSONCreationDate).toBe('2026-07-01');
  });

  it('normalises the PAN and copies personal details', () => {
    const json = build();
    const personalInfo = section(json, 'ITR.ITR1.PersonalInfo');

    expect(personalInfo.PAN).toBe('ABCDE1234F');
    expect(personalInfo.AssesseeName).toMatchObject({
      FirstName: 'Asha',
      SurNameOrOrgName: 'Kumar',
    });
    expect(personalInfo.DOB).toBe('1990-04-15');
    expect(section(json, 'ITR.ITR1.Verification.Declaration').AssesseeVerName).toBe('Asha Kumar');
  });

  it('carries the computed income, deductions and tax from the chosen regime', () => {
    const result = compareRegimes(INPUT);
    const json = build({ regime: 'old' });
    const income = section(json, 'ITR.ITR1.ITR1_IncomeDeductions');

    expect(section(json, 'ITR.ITR1.FilingStatus').OptOutNewTaxRegime).toBe('Y');
    expect(income.GrossTotIncome).toBe(Math.round(result.old.grossTotalIncome));
    expect(income.TotalIncome).toBe(Math.round(result.old.taxableIncome));
    expect(section(json, 'ITR.ITR1.ITR1_IncomeDeductions.DeductUndChapVIA').Section80C).toBe(
      150000,
    );
    expect(section(json, 'ITR.ITR1.ITR1_TaxComputation').NetTaxLiability).toBe(
      Math.round(result.old.totalTaxLiability),
    );
  });

  it('defaults to the recommended regime', () => {
    const result = compareRegimes(INPUT);
    const json = build();

    expect(section(json, 'ITR.ITR1.FilingStatus').OptOutNewTaxRegime).toBe(
      result.recommendedRegime === 'old' ? 'Y' : 'N',
    );
  });

  it('reports the balance payable and any refund due', () => {
    const result = compareRegimes(INPUT);
    const liability = Math.round(result[result.recommendedRegime].totalTaxLiability);
    const json = build();

    expect(section(json, 'ITR.ITR1.TaxPaid.TaxsPaid').TotalTaxesPaid).toBe(120000);
    expect(section(json, 'ITR.ITR1.TaxPaid').BalTaxPayable).toBe(Math.max(liability - 120000, 0));
    expect(section(json, 'ITR.ITR1.Refund').RefundDue).toBe(Math.max(120000 - liability, 0));
  });

  it('emits an ITR4 envelope for ITR-4', () => {
    const json = build({ form: 'ITR-4' });

    expect(Object.keys(section(json, 'ITR'))).toEqual(['ITR4']);
    expect(section(json, 'ITR.ITR4.Form_ITR4').Description).toBe('Sugam');
  });

  it.each([
    { taxpayerType: 'huf' as const },
    { otherIncomeSources: { isHuf: true } },
  ])('rejects HUF exports without Karta verification details: %o', (huf) => {
    const input: TaxCalculationInput = {
      ...INPUT,
      ...huf,
      businessIncome: { presumptive: { scheme: '44AD', digitalReceipts: 10000000 } },
    };
    const result = compareRegimes(input);
    for (const form of ['ITR-1', 'ITR-4'] as const) {
      expect(() => build({ form, input, result })).toThrow(
        'HUF ITR export is not supported because separate Karta verification details are required.',
      );
    }
  });

  it.each([
    { saleConsideration: 500000 },
    { tdsDeducted: 5000 },
  ])('rejects ITR-1 exports for break-even VDA activity: %o', (vda) => {
    const input: TaxCalculationInput = {
      ...INPUT,
      vda,
    };
    const result = compareRegimes(input);
    expect(() => build({ input, result })).toThrow(
      'ITR-1 cannot report the business, crypto, capital-gains',
    );
  });

  it('omits a New Regime let-out loss from the exported house-property head', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      houseProperty: { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 200000 },
    };
    const result = compareRegimes(input);
    const savedResult = {
      ...result,
      new: { ...result.new, housePropertyIncomeBeforeSetOff: -200000 },
    };

    expect(result.new.housePropertyIncomeBeforeSetOff).toBe(0);
    expect(result.old.housePropertyIncomeBeforeSetOff).toBe(-200000);
    for (const exported of [result, savedResult]) {
      const json = build({ input, result: exported, regime: 'new' });
      const income = section(json, 'ITR.ITR1.ITR1_IncomeDeductions');
      expect(income.TotalIncomeOfHP).toBe(0);
      expect(income.GrossTotIncome).toBe(Math.round(result.new.grossTotalIncome));
    }
  });

  it('preserves ITR-4 business and house-property income heads before loss set-off', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      houseProperty: {
        type: 'let-out',
        annualRentReceived: 0,
        homeLoanInterest: 200000,
      },
      businessIncome: {
        presumptive: {
          scheme: '44AD',
          digitalReceipts: 10000000,
        },
      },
    };
    const result = compareRegimes(input);
    const json = build({
      form: 'ITR-4',
      input,
      result,
      regime: 'old',
    });
    const income = section(json, 'ITR.ITR4.ITR4_IncomeDeductions');

    expect(income.IncomeFromBusinessProf).toBe(600000);
    expect(income.TotalIncomeOfHP).toBe(-200000);
    expect(income.GrossTotIncome).toBe(Math.round(result.old.grossTotalIncome));
  });

  it('rejects legacy ITR-4 exports with a presumptive head missing pre-setoff data', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      businessIncome: {
        presumptive: {
          scheme: '44AD',
          digitalReceipts: 10000000,
        },
      },
    };
    const result = compareRegimes(input);
    const legacyResult = {
      ...result,
      old: { ...result.old, business: undefined },
      new: { ...result.new, business: undefined },
    };

    expect(() =>
      build({ form: 'ITR-4', input, result: legacyResult, regime: 'old' }),
    ).toThrow(/Recalculate the return in the current version/);
  });

  it('rejects legacy ITR-4 exports with a house-property head missing pre-setoff data', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      houseProperty: {
        type: 'let-out',
        annualRentReceived: 0,
        homeLoanInterest: 200000,
      },
    };
    const result = compareRegimes(input);
    const legacyResult = {
      ...result,
      old: { ...result.old, housePropertyIncomeBeforeSetOff: undefined },
      new: { ...result.new, housePropertyIncomeBeforeSetOff: undefined },
    };

    expect(() =>
      build({ form: 'ITR-4', input, result: legacyResult, regime: 'old' }),
    ).toThrow(/Recalculate the return in the current version/);
  });

  it('uses zero legacy income-head fallback only when no house or business input exists', () => {
    const result = compareRegimes(INPUT);
    const legacyResult = {
      ...result,
      old: {
        ...result.old,
        business: undefined,
        housePropertyIncomeBeforeSetOff: undefined,
      },
      new: {
        ...result.new,
        business: undefined,
        housePropertyIncomeBeforeSetOff: undefined,
      },
    };
    const json = build({ form: 'ITR-4', result: legacyResult, regime: 'old' });
    const income = section(json, 'ITR.ITR4.ITR4_IncomeDeductions');

    expect(income.IncomeFromBusinessProf).toBe(0);
    expect(income.TotalIncomeOfHP).toBe(0);
    expect(income.GrossTotIncome).toBe(Math.round(result.old.grossTotalIncome));
  });

  it.each([undefined, 'indianListed'] as const)('exports RSU vesting perquisites as salary with source %s, including when there is no other salary', (gainSource) => {
    const input: TaxCalculationInput = {
      ...INPUT,
      salary: undefined,
      esopRsu: { gainSource, perquisiteValue: 500000 },
    };
    const result = compareRegimes(input);
    const json = build({ input, result });
    const income = section(json, 'ITR.ITR1.ITR1_IncomeDeductions');

    expect(income).toMatchObject({
      GrossSalary: 500000,
      Salary: 0,
      PerquisitesValue: 500000,
      IncomeFromSal: Math.round(
        result[result.recommendedRegime].taxableSalaryIncome -
          result[result.recommendedRegime].deductionsBreakdown.standardDeduction,
      ),
    });
  });

  it('allows Indian listed-share vesting perquisites in otherwise eligible ITR-4 exports', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      businessIncome: {
        presumptive: { scheme: '44AD', digitalReceipts: 1000000 },
      },
      esopRsu: { gainSource: 'indianListed', perquisiteValue: 500000 },
    };
    const result = compareRegimes(input);
    const json = build({
      form: 'ITR-4',
      input,
      result,
      taxesPaidBreakdown: { tds: input.taxAlreadyPaid ?? 0 },
    });

    expect(section(json, 'ITR.ITR4.ITR4_IncomeDeductions')).toMatchObject({
      PerquisitesValue: 500000,
    });
  });

  it('exports other perquisites and profits in lieu separately without double counting ESOP', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      salary: {
        basic: 600000,
        hraReceived: 0,
        rentPaid: 0,
        cityType: 'metro',
        lta: 0,
        specialAllowance: 300000,
        perquisites: 50000,
        profitsInLieu: 100000,
      },
      esopRsu: { perquisiteValue: 50000 },
    };
    const result = compareRegimes(input);
    const json = build({ input, result });
    const income = section(json, 'ITR.ITR1.ITR1_IncomeDeductions');

    expect(income).toMatchObject({
      GrossSalary: 1100000,
      Salary: 900000,
      PerquisitesValue: 100000,
      ProfitsInLieuOfSalary: 100000,
    });
  });

  it.each(['ITR-1', 'ITR-4'] as const)(
    'rounds salary components before summing gross salary for %s',
    (form) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        salary: {
          ...INPUT.salary!,
          basic: 900000.4,
          perquisites: 50000.3,
          profitsInLieu: 100000.6,
        },
        esopRsu: { gainSource: 'indianListed', perquisiteValue: 50000.3 },
      };
      const json = build({ form, input, result: compareRegimes(input) });
      const key = form === 'ITR-1' ? 'ITR1' : 'ITR4';
      expect(section(json, `ITR.${key}.${key}_IncomeDeductions`)).toMatchObject({
        Salary: 1500000,
        PerquisitesValue: 100001,
        ProfitsInLieuOfSalary: 100001,
        GrossSalary: 1700002,
      });
    },
  );

  it.each(['ITR-1', 'ITR-4'] as const)(
    'rejects ESOP/RSU sale gains for %s rather than omitting them',
    (form) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        taxAlreadyPaid: 0,
        esopRsu: { longTermGain: 250000 },
      };
      const result = compareRegimes(input);

      expect(() => build({ form, input, result, taxesPaidBreakdown: undefined })).toThrow(
        ItrJsonError,
      );
    },
  );

  it.each(['ITR-1', 'ITR-4'] as const)(
    'rejects %s exports when unlisted equity holdings are declared',
    (form) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        otherIncomeSources: { hasUnlistedEquityShares: true },
      };
      expect(() => build({ form, input, result: compareRegimes(input) })).toThrow(ItrJsonError);
    },
  );

  it.each(['ITR-1', 'ITR-4'] as const)(
    'rejects %s exports for company directors',
    (form) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        otherIncomeSources: { isCompanyDirector: true },
      };
      expect(() => build({ form, input, result: compareRegimes(input) })).toThrow(ItrJsonError);
    },
  );

  it('rejects an ITR-1 export for computed salary-only income above ₹50,00,000', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      salary: {
        basic: 5075001,
        hraReceived: 0,
        rentPaid: 0,
        cityType: 'metro',
        lta: 0,
        specialAllowance: 0,
      },
      otherIncome: undefined,
      deductions: { section80C: 25000 },
      otherIncomeSources: undefined,
    };
    const result = compareRegimes(input);

    expect(result[result.recommendedRegime].taxableIncome).toBeGreaterThan(5000000);
    expect(() => build({ form: 'ITR-1', input, result })).toThrow(ItrJsonError);
  });

  it('accepts exact ₹50,00,000 salary-only income for ITR-1', () => {
    const input: TaxCalculationInput = {
      ...INPUT,
      salary: {
        basic: 5075000,
        hraReceived: 0,
        rentPaid: 0,
        cityType: 'metro',
        lta: 0,
        specialAllowance: 0,
      },
      otherIncome: undefined,
      deductions: { section80C: 25000 },
      otherIncomeSources: undefined,
    };
    const result = compareRegimes(input);

    expect(result.new.taxableIncome).toBe(5000000);
    expect(result.old.taxableIncome).toBe(5000000);
    expect(() => build({ form: 'ITR-1', input, result })).not.toThrow();
  });

  it.each([
    { salary: 5015000, label: 'exact ₹50,00,000' },
    { salary: 5015001, label: 'above ₹50,00,000' },
  ])('applies the ITR-4 income limit at $label', ({ salary }) => {
    const input: TaxCalculationInput = {
      ...INPUT,
      salary: {
        basic: salary,
        hraReceived: 0,
        rentPaid: 0,
        cityType: 'metro',
        lta: 0,
        specialAllowance: 0,
      },
      otherIncome: undefined,
      deductions: { section80C: 25000 },
      businessIncome: {
        presumptive: { scheme: '44AD', digitalReceipts: 1000000 },
      },
      otherIncomeSources: undefined,
    };
    const result = compareRegimes(input);

    if (salary === 5015000) {
      expect(result.new.taxableIncome).toBe(5000000);
      expect(result.old.taxableIncome).toBe(5000000);
      expect(() => build({ form: 'ITR-4', input, result })).not.toThrow();
    } else {
      expect(result.new.taxableIncome).toBe(5000001);
      expect(result.old.taxableIncome).toBe(5000001);
      expect(() => build({ form: 'ITR-4', input, result })).toThrow(ItrJsonError);
    }
  });

  it.each([
    ['ITR-1', 'foreign'],
    ['ITR-4', 'foreign'],
    ['ITR-1', 'indianUnlisted'],
    ['ITR-4', 'indianUnlisted'],
  ] as const)(
    'rejects %s exports for %s employer-share vesting',
    (form, gainSource) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        esopRsu: { gainSource, perquisiteValue: 500000 },
      };
      const result = compareRegimes(input);
      expect(() => build({ form, input, result })).toThrow(ItrJsonError);
    },
  );

  it.each(['ITR-1', 'ITR-4'] as const)(
    'rejects %s exports when business losses are declared for carry-forward',
    (form) => {
      const input: TaxCalculationInput = {
        ...INPUT,
        otherIncomeSources: { hasBusinessLossesToCarryForward: true },
      };
      const result = compareRegimes(input);

      expect(() => build({ form, input, result })).toThrow(ItrJsonError);
    },
  );

  it('rejects unsupported forms and invalid PANs', () => {
    expect(() => build({ form: 'ITR-2' })).toThrow(ItrJsonError);
    expect(() => build({ taxpayer: { ...TAXPAYER, pan: 'NOTAPAN' } })).toThrow(ItrJsonError);
  });

  it('requires a taxes-paid breakdown that matches taxAlreadyPaid', () => {
    expect(() => build({ taxesPaidBreakdown: undefined })).toThrow(ItrJsonError);
    expect(() => build({ taxesPaidBreakdown: { tds: 1000 } })).toThrow(ItrJsonError);
  });

  it('splits the taxes-paid breakdown into the correct ITR categories', () => {
    const json = build({
      taxesPaidBreakdown: { tds: 70000, tcs: 5000, advanceTax: 30000, selfAssessmentTax: 15000 },
    });
    const result = compareRegimes(INPUT);
    const liability = Math.round(result[result.recommendedRegime].totalTaxLiability);

    expect(section(json, 'ITR.ITR1.TaxPaid.TaxsPaid')).toMatchObject({
      TDS: 70000,
      TCS: 5000,
      AdvanceTax: 30000,
      SelfAssessmentTax: 15000,
      TotalTaxesPaid: 120000,
    });
    expect(section(json, 'ITR.ITR1.TaxPaid').BalTaxPayable).toBe(Math.max(liability - 120000, 0));
  });

  it('reports zero taxes paid when taxAlreadyPaid is 0, without requiring a breakdown', () => {
    const input = { ...INPUT, taxAlreadyPaid: 0 };
    const result = compareRegimes(input);
    const liability = Math.round(result[result.recommendedRegime].totalTaxLiability);
    const json = generateItrJson({
      form: 'ITR-1',
      assessmentYear: 'FY2025-26',
      input,
      result,
      taxpayer: TAXPAYER,
      createdAt: new Date('2026-07-01T10:00:00Z'),
    });

    expect(section(json, 'ITR.ITR1.TaxPaid.TaxsPaid')).toMatchObject({
      TDS: 0,
      TCS: 0,
      AdvanceTax: 0,
      SelfAssessmentTax: 0,
      TotalTaxesPaid: 0,
    });
    expect(section(json, 'ITR.ITR1.TaxPaid').BalTaxPayable).toBe(liability);
  });
});
