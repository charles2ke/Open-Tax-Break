import { describe, expect, it } from 'vitest';
import { calculateTaxForRegime } from '../src/calculators/regime';
import { buildItrRecommenderInput, recommendItrForm } from '../src/calculators/itrRecommender';
import { presumptiveLimit } from '../src/calculators/business';
import type { TaxCalculationInput } from '../src/types';

const salary = (specialAllowance: number): TaxCalculationInput['salary'] => ({
  basic: 0,
  hraReceived: 0,
  rentPaid: 0,
  cityType: 'non-metro',
  lta: 0,
  specialAllowance,
});

const calc = (input: Partial<TaxCalculationInput>, regime: 'old' | 'new' = 'new') =>
  calculateTaxForRegime(
    { assessmentYear: 'FY2025-26', ageCategory: 'below60', ...input },
    regime,
  );

describe('Crypto / VDA (Section 115BBH)', () => {
  it('worked example: taxes 1,00,000 of gains at 30% plus 4% cess with no rebate', () => {
    const result = calc({ vda: { gains: 100000 } });
    expect(result.vda?.tax).toBe(30000);
    expect(result.totalTaxLiability).toBe(31200);
    expect(result.grossTotalIncome).toBe(0);
    expect(result.taxableIncome).toBe(0);
    expect(result.effectiveTaxRate).toBeCloseTo(31.2);
  });

  it('includes special-rate gains in the effective-rate denominator only once', () => {
    const result = calc({
      otherIncome: { otherIncome: 100000 },
      capitalGains: { equitySTCG: 100000, otherSTCG: 50000, otherLTCG: 200000 },
      vda: { gains: 100000 },
    });
    expect(result.grossTotalIncome).toBe(150000);
    expect(result.taxableIncome).toBe(150000);
    expect(result.effectiveTaxRate).toBeCloseTo((result.totalTaxLiability / 550000) * 100);
    expect(calc({}).effectiveTaxRate).toBe(0);
    const earlier = calc({ assessmentYear: 'FY2021-22', vda: { gains: 600000 } }, 'old');
    expect(earlier.effectiveTaxRate).toBeCloseTo((earlier.totalTaxLiability / 600000) * 100);
  });

  it('does not grant 87A rebate when ordinary income plus VDA gains exceeds the rebate limit', () => {
    const result = calc({
      salary: salary(975000),
      vda: { gains: 500000 },
    });
    // Ordinary 9,00,000 after the 75,000 standard deduction: slab tax 30,000. Total 14,00,000 is
    // 2,00,000 over the limit, more than the 1,80,000 total tax, so there is no marginal relief.
    expect(result.taxableIncome).toBe(900000);
    expect(result.taxBeforeRebate).toBeCloseTo(30000);
    expect(result.rebate).toBe(0);
    expect(result.totalTaxLiability).toBe(187200);
  });

  it('does not let a crypto loss reduce crypto gains or any other income', () => {
    const base = calc({ salary: salary(2000000), vda: { gains: 100000 } });
    const withLoss = calc({ salary: salary(2000000), vda: { gains: 100000, losses: 90000 } });
    expect(withLoss.totalTaxLiability).toBe(base.totalTaxLiability);
    expect(withLoss.vda?.disallowedLosses).toBe(90000);
    expect(withLoss.losses?.carryForward).toEqual([]);
  });

  it('does not let a business loss or Chapter VI-A deductions reduce crypto gains', () => {
    const result = calc(
      {
        vda: { gains: 100000 },
        businessIncome: { fnoProfitOrLoss: -500000 },
        deductions: { section80C: 150000 },
      },
      'old',
    );
    expect(result.totalTaxLiability).toBe(31200);
  });

  it('reconciles the 1% TDS with the sale consideration', () => {
    const vda = (tdsDeducted: number) =>
      calc({ vda: { gains: 1, saleConsideration: 500000, tdsDeducted } }).vda;
    expect(vda(5000)).toMatchObject({ expectedTds: 5000, tdsDifference: 0 });
    expect(vda(3000)).toMatchObject({ tdsDifference: -2000 });
  });

  it('taxes gains at slab rates before FY 2022-23', () => {
    const result = calc({ assessmentYear: 'FY2021-22', vda: { gains: 300000 } }, 'old');
    expect(result.vda?.tax).toBe(0);
    expect(result.grossTotalIncome).toBe(300000);
  });

  it('lets current-year business losses offset ordinary VDA gains only before FY 2022-23', () => {
    const earlier = calc({
      assessmentYear: 'FY2021-22',
      vda: { gains: 1000000 },
      businessIncome: { fnoProfitOrLoss: -1000000 },
    }, 'old');
    expect(earlier.grossTotalIncome).toBe(0);
    expect(earlier.taxableIncome).toBe(0);
    expect(earlier.losses?.carryForward).toEqual([]);
    expect(earlier.losses?.currentYear).toContainEqual({
      incurredIn: 'FY2021-22',
      kind: 'business',
      against: 'ordinaryVda',
      amount: 1000000,
    });

    const later = calc({
      assessmentYear: 'FY2025-26',
      vda: { gains: 1000000 },
      businessIncome: { fnoProfitOrLoss: -1000000 },
    }, 'old');
    expect(later.grossTotalIncome).toBe(0);
    expect(later.losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'business', amount: 1000000 },
    ]);
  });
});

describe('F&O, intraday and business income', () => {
  it('worked example: F&O profit is added to salary and taxed at slab rates', () => {
    const withFno = calc({ salary: salary(1500000), businessIncome: { fnoProfitOrLoss: 200000 } });
    // Taxable income 15,00,000 - 75,000 + 2,00,000 = 16,25,000.
    // 20,000 + 40,000 + 60,000 + 5,000 (25,000 @ 20%) = 1,25,000, plus 4% cess.
    expect(withFno.taxableIncome).toBe(1625000);
    expect(withFno.totalTaxLiability).toBe(130000);
  });

  it('worked example: an F&O loss reduces interest but never salary', () => {
    const result = calc({
      salary: salary(1500000),
      otherIncome: { otherInterest: 100000 },
      businessIncome: { fnoProfitOrLoss: -250000 },
    });
    expect(result.grossTotalIncome).toBe(1500000);
    expect(result.losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'business', amount: 150000 },
    ]);
  });

  it('ring-fences intraday losses but lets F&O losses use intraday profit', () => {
    const intradayLoss = calc({
      businessIncome: { fnoProfitOrLoss: 300000, intradayProfitOrLoss: -100000 },
    });
    expect(intradayLoss.grossTotalIncome).toBe(300000);
    expect(intradayLoss.losses?.carryForward[0]).toMatchObject({
      kind: 'speculative',
      amount: 100000,
    });
    const fnoLoss = calc({
      businessIncome: { fnoProfitOrLoss: -100000, intradayProfitOrLoss: 300000 },
    });
    expect(fnoLoss.grossTotalIncome).toBe(200000);
    expect(fnoLoss.losses?.carryForward).toEqual([]);
  });

  it('computes presumptive income under 44AD and 44ADA', () => {
    const income = (scheme: '44AD' | '44ADA') =>
      calc({
        businessIncome: { presumptive: { scheme, digitalReceipts: 1000000, cashReceipts: 100000 } },
      }).business?.presumptiveIncome;
    expect(income('44AD')).toBeCloseTo(68000, 6);
    expect(income('44ADA')).toBe(550000);
  });

  it('raises the presumptive limits only for low-cash receipts from FY 2023-24', () => {
    const digital = { scheme: '44AD', digitalReceipts: 25000000 } as const;
    expect(presumptiveLimit(digital, 'FY2025-26').exceeded).toBe(false);
    expect(presumptiveLimit(digital, 'FY2022-23').exceeded).toBe(true);
    const cashHeavy = { scheme: '44ADA', digitalReceipts: 4000000, cashReceipts: 1500000 } as const;
    expect(presumptiveLimit(cashHeavy, 'FY2025-26')).toEqual({ limit: 5000000, exceeded: true });
  });
});

describe('Loss set-off and carry-forward', () => {
  it('sets a short-term loss off against any gain and a long-term loss only against LTCG', () => {
    const result = calc({
      capitalGains: { equitySTCG: 100000, equityLTCG: 325000, shortTermLoss: 150000 },
    });
    expect(result.capitalGains.equitySTCG).toBe(0);
    expect(result.capitalGains.equityLTCG).toBe(275000);

    const longLoss = calc({ capitalGains: { equitySTCG: 100000, longTermLoss: 40000 } });
    expect(longLoss.capitalGains.equitySTCG).toBe(100000);
    expect(longLoss.losses?.carryForward[0]).toMatchObject({ kind: 'longTermCapital' });
  });

  it('uses the oldest brought-forward loss first and drops expired ones', () => {
    const result = calc({
      businessIncome: { fnoProfitOrLoss: 100000, intradayProfitOrLoss: 50000 },
      broughtForwardLosses: [
        { incurredIn: 'FY2023-24', kind: 'business', amount: 80000 },
        { incurredIn: 'FY2017-18', kind: 'business', amount: 60000 },
        { incurredIn: 'FY2016-17', kind: 'business', amount: 10000 },
        { incurredIn: 'FY2020-21', kind: 'speculative', amount: 5000 },
      ],
    });
    expect(result.grossTotalIncome).toBe(10000);
    expect(result.losses?.broughtForward[0].incurredIn).toBe('FY2017-18');
    expect(result.losses?.expired.map((entry) => entry.incurredIn)).toEqual([
      'FY2016-17',
      'FY2020-21',
    ]);
  });

  it('carries forward house property loss above 2,00,000 in the old regime', () => {
    const input: Partial<TaxCalculationInput> = {
      salary: salary(1500000),
      houseProperty: { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 350000 },
    };
    expect(calc(input, 'old').losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'houseProperty', amount: 150000 },
    ]);
    expect(calc(input, 'new').losses?.carryForward).toEqual([]);
  });

  it('carries all unabsorbed house loss, after salary standard deduction and the annual cap', () => {
    const houseProperty = { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 350000 } as const;
    expect(calc({ houseProperty }, 'old').losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'houseProperty', amount: 350000 },
    ]);
    const result = calc({ salary: salary(100000), houseProperty }, 'old');
    expect(result.deductionsBreakdown.standardDeduction).toBe(50000);
    expect(result.grossTotalIncome).toBe(50000);
    expect(result.taxableIncome).toBe(0);
    expect(result.losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'houseProperty', amount: 300000 },
    ]);
  });

  it('sets off house loss against special-rate capital gains, but not special-rate VDA', () => {
    const houseProperty = { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 350000 } as const;
    const result = calc({ houseProperty, capitalGains: { equitySTCG: 120000 }, vda: { gains: 100000 } }, 'old');
    expect(result.capitalGains.equitySTCG).toBe(0);
    expect(result.vda?.tax).toBe(30000);
    expect(result.losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'houseProperty', amount: 230000 },
    ]);
    expect(result.losses?.currentYear).toContainEqual({
      incurredIn: 'FY2025-26', kind: 'houseProperty', against: 'equitySTCG', amount: 120000,
    });
    const earlier = calc({ assessmentYear: 'FY2021-22', houseProperty, vda: { gains: 100000 } }, 'old');
    expect(earlier.grossTotalIncome).toBe(0);
    expect(earlier.losses?.carryForward[0].amount).toBe(250000);
  });

  it('caps house loss applied to mixed capital gains and retains the remaining gains', () => {
    const result = calc({
      houseProperty: { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 350000 },
      capitalGains: { otherSTCG: 80000, equitySTCG: 180000, otherLTCG: 100000 },
    }, 'old');
    expect(result.capitalGains.otherSTCG).toBe(0);
    expect(result.capitalGains.equitySTCG).toBe(60000);
    expect(result.capitalGains.otherLTCG).toBe(100000);
    expect(result.losses?.carryForward).toEqual([
      { incurredIn: 'FY2025-26', kind: 'houseProperty', amount: 150000 },
    ]);
  });

  it('uses current house loss before brought-forward business loss against business income', () => {
    const result = calc({
      businessIncome: { fnoProfitOrLoss: 100000 },
      houseProperty: { type: 'let-out', annualRentReceived: 0, homeLoanInterest: 100000 },
      broughtForwardLosses: [{ incurredIn: 'FY2024-25', kind: 'business', amount: 100000 }],
    }, 'old');
    expect(result.losses?.currentYear).toContainEqual({
      incurredIn: 'FY2025-26', kind: 'houseProperty', against: 'business', amount: 100000,
    });
    expect(result.losses?.broughtForward).toEqual([]);
    expect(result.losses?.carryForward).toEqual([
      { incurredIn: 'FY2024-25', kind: 'business', amount: 100000 },
    ]);
  });

  it('limits interest deductions to the proportion of interest remaining after set-off', () => {
    for (const ageCategory of ['below60', '60to80'] as const) {
      const result = calc({
        ageCategory,
        salary: salary(1000000),
        otherIncome: { savingsInterest: 50000 },
        businessIncome: { fnoProfitOrLoss: -50000 },
      }, 'old');
      expect(result.deductionsBreakdown.section80TTA_TTB).toBe(0);
      expect(result.taxableIncome).toBe(950000);
    }
    const partial = calc({
      ageCategory: '60to80',
      otherIncome: { savingsInterest: 40000, dividendIncome: 60000 },
      businessIncome: { fnoProfitOrLoss: -50000 },
    }, 'old');
    expect(partial.deductionsBreakdown.section80TTA_TTB).toBe(20000);
  });
});

describe('Residency and foreign income', () => {
  const foreignIncome: TaxCalculationInput['foreignIncome'] = [
    { country: 'US', head: 'dividend', amount: 200000, taxPaid: 50000 },
  ];

  it('worked example: limits the foreign tax credit to the Indian tax on that income', () => {
    const result = calc({ salary: salary(1875000), foreignIncome });
    // Taxable 20,00,000: tax 2,00,000 + 4% cess = 2,08,000, an average rate of 10.4%.
    expect(result.taxableIncome).toBe(2000000);
    expect(result.foreign?.foreignTaxCredit).toBeCloseTo(20800, 6);
    expect(result.totalTaxLiability).toBe(187200);
  });

  it('excludes foreign income for non-residents and RNOR', () => {
    for (const residency of ['nonResident', 'rnor'] as const) {
      const result = calc({ salary: salary(1875000), foreignIncome, residency });
      expect(result.taxableIncome).toBe(1800000);
      expect(result.foreign?.foreignTaxCredit).toBe(0);
    }
  });

  it('bases credit on foreign income remaining after losses and deductions', () => {
    const fullyOffset = calc({
      salary: salary(2000000),
      foreignIncome: [{ country: 'US', head: 'interest', amount: 50000, taxPaid: 20000 }],
      businessIncome: { fnoProfitOrLoss: -50000 },
    }, 'old');
    expect(fullyOffset.foreign?.foreignTaxCredit).toBe(0);

    const deducted = calc({
      foreignIncome: [{ country: 'US', head: 'salary', amount: 50000, taxPaid: 20000 }],
      otherIncome: { otherIncome: 2000000 },
    }, 'old');
    expect(deducted.foreign?.foreignTaxCredit).toBe(0);

    const partial = calc({
      salary: salary(2000000),
      foreignIncome: [{ country: 'US', head: 'dividend', amount: 100000, taxPaid: 50000 }],
      businessIncome: { fnoProfitOrLoss: -50000 },
      deductions: { section80C: 100000 },
    }, 'old');
    const ordinaryAfterStandard = 2000000 - 50000 + 50000;
    const remainingForeign = 50000 * (partial.taxableIncome / ordinaryAfterStandard);
    const indianTax = partial.taxAfterRebate + partial.surcharge + partial.cess;
    expect(partial.foreign?.foreignTaxCredit).toBeCloseTo(
      remainingForeign * indianTax / partial.taxableIncome,
    );
  });

  it('apportions mixed domestic and foreign interest losses without overstating credit', () => {
    const result = calc({
      salary: salary(2000000),
      otherIncome: { savingsInterest: 50000 },
      foreignIncome: [{ country: 'US', head: 'interest', amount: 50000, taxPaid: 4000 }],
      businessIncome: { fnoProfitOrLoss: -50000 },
    }, 'old');
    expect(result.deductionsBreakdown.section80TTA_TTB).toBe(10000);
    expect(result.foreign?.foreignTaxCredit).toBeCloseTo(4000);
  });

  it('apportions the salary standard deduction across domestic and foreign salary', () => {
    const result = calc({
      salary: salary(100000),
      foreignIncome: [{ country: 'US', head: 'salary', amount: 100000, taxPaid: 10000 }],
      otherIncome: { otherIncome: 2000000 },
    }, 'old');
    expect(result.deductionsBreakdown.standardDeduction).toBe(50000);
    expect(result.foreign?.foreignTaxCredit).toBeCloseTo(10000);
  });

  it('gives no 87A rebate or senior slab to non-residents', () => {
    const resident = calc({ salary: salary(1000000) });
    const nonResident = calc({ salary: salary(1000000), residency: 'nonResident' });
    expect(resident.totalTaxLiability).toBe(0);
    expect(nonResident.rebate).toBe(0);
    expect(nonResident.totalTaxLiability).toBeGreaterThan(0);
  });

  it('taxes vested RSUs as salary and foreign share gains under Section 112', () => {
    const result = calc({ esopRsu: { perquisiteValue: 500000, longTermGain: 200000 } });
    expect(result.taxableSalaryIncome).toBe(500000);
    expect(result.capitalGains.otherLTCGTax).toBe(25000);
  });
});

describe('HUF returns', () => {
  it('gives no 87A rebate', () => {
    const result = calc({ taxpayerType: 'huf', otherIncome: { otherIncome: 600000 } });
    expect(result.rebate).toBe(0);
    expect(result.totalTaxLiability).toBe(10400);
  });
});

describe('ITR form for the new income types', () => {
  const form = (input: Partial<TaxCalculationInput>) => {
    const full: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      ...input,
    };
    return recommendItrForm(
      buildItrRecommenderInput(full, calculateTaxForRegime(full, 'new')),
    ).recommendedForm;
  };

  it('picks the form from the income entered', () => {
    const presumptive = { scheme: '44AD', digitalReceipts: 1000000 } as const;
    expect(form({ salary: salary(800000) })).toBe('ITR-1');
    expect(form({ vda: { gains: 1000 } })).toBe('ITR-2');
    expect(form({ residency: 'nonResident' })).toBe('ITR-2');
    expect(form({ taxpayerType: 'huf' })).toBe('ITR-2');
    expect(form({ businessIncome: { fnoProfitOrLoss: -1000 } })).toBe('ITR-3');
    expect(form({ businessIncome: { presumptive } })).toBe('ITR-4');
    expect(form({ businessIncome: { presumptive }, vda: { gains: 1000 } })).toBe('ITR-3');
    expect(
      form({
        businessIncome: { presumptive },
        foreignAssets: [{ country: 'US', kind: 'bank', description: 'Savings' }],
      }),
    ).toBe('ITR-3');
  });
});
