import { describe, expect, it } from 'vitest';
import {
  buildItrRecommenderInput,
  recommendItrForm,
} from '../src/calculators/itrRecommender';
import { calculateAdvanceTax } from '../src/calculators/advanceTax';
import { calculateTaxForRegime } from '../src';
import type { TaxCalculationInput } from '../src';

describe('recommendItrForm', () => {
  it('preserves declared presumptive taxation unless detailed non-presumptive business contradicts it', () => {
    const declaredPresumptive: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      otherIncomeSources: {
        hasBusinessOrProfessionIncome: true,
        isPresumptiveTaxationScheme: true,
      },
    };
    expect(
      recommendItrForm(
        buildItrRecommenderInput(
          declaredPresumptive,
          calculateTaxForRegime(declaredPresumptive, 'new'),
        ),
      ).recommendedForm,
    ).toBe('ITR-4');

    const contradictory: TaxCalculationInput = {
      ...declaredPresumptive,
      businessIncome: { regularProfitOrLoss: 100000 },
    };
    expect(
      recommendItrForm(
        buildItrRecommenderInput(contradictory, calculateTaxForRegime(contradictory, 'new')),
      ).recommendedForm,
    ).toBe('ITR-3');
  });

  it('uses detailed presumptive business even when declared presumptive is false', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: {
        presumptive: { scheme: '44AD', digitalReceipts: 500000 },
      },
      otherIncomeSources: { isPresumptiveTaxationScheme: false },
    };
    expect(
      recommendItrForm(
        buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new')),
      ).recommendedForm,
    ).toBe('ITR-4');
  });

  it('keeps over-limit 44ADA receipts as business income and uses the quarterly advance-tax schedule', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: '60to80',
      businessIncome: {
        presumptive: { scheme: '44ADA', digitalReceipts: 9000000 },
      },
    };
    const facts = buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));

    expect(facts).toMatchObject({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: false,
    });
    expect(recommendItrForm(facts).recommendedForm).toBe('ITR-3');
    expect(
      calculateAdvanceTax(100000, 0, input.assessmentYear, facts.isPresumptiveTaxationScheme)
        .installments,
    ).toHaveLength(4);
  });

  it('does not infer an eligible scheme for non-residents or HUFs using 44ADA', () => {
    const forInput = (input: TaxCalculationInput) =>
      buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));

    const declaredNonResident: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: { presumptive: { scheme: '44AD', digitalReceipts: 500000 } },
      otherIncomeSources: { isResidentIndividual: false },
    };
    const nonResident: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      residency: 'nonResident',
      businessIncome: { presumptive: { scheme: '44AD', digitalReceipts: 500000 } },
    };
    const huf44ada: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      taxpayerType: 'huf',
      businessIncome: { presumptive: { scheme: '44ADA', digitalReceipts: 500000 } },
    };
    const huf44ad: TaxCalculationInput = {
      ...huf44ada,
      businessIncome: { presumptive: { scheme: '44AD', digitalReceipts: 500000 } },
    };

    const declaredNonResidentFacts = forInput(declaredNonResident);
    expect(declaredNonResidentFacts).toMatchObject({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: false,
    });
    expect(
      calculateAdvanceTax(
        100000,
        0,
        declaredNonResident.assessmentYear,
        declaredNonResidentFacts.isPresumptiveTaxationScheme,
      ).installments,
    ).toHaveLength(4);
    expect(forInput(nonResident)).toMatchObject({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: false,
    });
    expect(forInput(huf44ada)).toMatchObject({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: false,
    });
    expect(forInput(huf44ad).isPresumptiveTaxationScheme).toBe(true);
  });

  it('does not treat declared non-presumptive business as presumptive due to other receipts', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: {
        presumptive: { scheme: '44AD', digitalReceipts: 500000 },
      },
      otherIncomeSources: {
        hasBusinessOrProfessionIncome: true,
        isPresumptiveTaxationScheme: false,
      },
    };
    expect(
      recommendItrForm(
        buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new')),
      ).recommendedForm,
    ).toBe('ITR-3');
  });

  it('preserves independently declared disqualifying facts while combining calculated facts', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      otherIncomeSources: {
        hasForeignAssetsOrIncome: true,
        isResidentIndividual: false,
        hasLossesToCarryForward: true,
        hasMultipleHouseProperties: true,
        totalIncome: 6000000,
      },
    };
    const facts = buildItrRecommenderInput(
      input,
      calculateTaxForRegime(input, 'new'),
    );

    expect(facts).toMatchObject({
      hasForeignAssetsOrIncome: true,
      isResidentIndividual: false,
      hasLossesToCarryForward: true,
      hasMultipleHouseProperties: true,
      totalIncome: 6000000,
    });
    expect(recommendItrForm(facts).recommendedForm).toBe('ITR-2');
  });

  it.each(['business', 'speculative'] as const)(
    'recommends ITR-3 for an unexpired carried-forward %s loss',
    (kind) => {
      const input: TaxCalculationInput = {
        assessmentYear: 'FY2025-26',
        ageCategory: 'below60',
        broughtForwardLosses: [{ incurredIn: 'FY2024-25', kind, amount: 25000 }],
      };
      const facts = buildItrRecommenderInput(
        input,
        calculateTaxForRegime(input, 'new'),
      );

      expect(facts).toMatchObject({
        hasBusinessOrProfessionIncome: false,
        hasBusinessLossesToCarryForward: true,
        hasLossesToCarryForward: true,
      });
      expect(recommendItrForm(facts).recommendedForm).toBe('ITR-3');
    },
  );

  it('does not infer a carried loss from losses that were fully set off or expired', () => {
    const fullySetOff: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: { regularProfitOrLoss: 25000 },
      broughtForwardLosses: [
        { incurredIn: 'FY2024-25', kind: 'business', amount: 25000 },
      ],
    };
    const expired: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      broughtForwardLosses: [
        { incurredIn: 'FY2016-17', kind: 'business', amount: 25000 },
        { incurredIn: 'FY2020-21', kind: 'speculative', amount: 25000 },
      ],
    };

    const setOffFacts = buildItrRecommenderInput(
      fullySetOff,
      calculateTaxForRegime(fullySetOff, 'new'),
    );
    expect(setOffFacts).toMatchObject({
      hasBusinessLossesToCarryForward: false,
      hasLossesToCarryForward: true,
    });

    const expiredBreakdown = calculateTaxForRegime(expired, 'new');
    const expiredFacts = buildItrRecommenderInput(expired, expiredBreakdown);
    expect(expiredBreakdown.losses?.expired).toHaveLength(2);
    expect(expiredFacts).toMatchObject({
      hasBusinessLossesToCarryForward: false,
      hasLossesToCarryForward: true,
    });
    expect(recommendItrForm(expiredFacts).recommendedForm).toBe('ITR-2');
  });

  it('continues to recommend ITR-2 for other unexpired carried-forward losses', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      broughtForwardLosses: [
        { incurredIn: 'FY2024-25', kind: 'longTermCapital', amount: 25000 },
      ],
    };
    const facts = buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));

    expect(facts.hasLossesToCarryForward).toBe(true);
    expect(facts.hasBusinessLossesToCarryForward).toBe(false);
    expect(recommendItrForm(facts).recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-1 for simple salary + single house property + other income', () => {
    const result = recommendItrForm({
      hasSalaryIncome: true,
      hasSingleHouseProperty: true,
      totalIncome: 1200000,
    });
    expect(result.recommendedForm).toBe('ITR-1');
  });

  it('recommends ITR-2 when capital gains are present', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, hasCapitalGains: true });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('treats break-even VDA consideration and 194S TDS as VDA activity', () => {
    for (const vda of [
      { saleConsideration: 500000 },
      { tdsDeducted: 5000 },
    ]) {
      const input: TaxCalculationInput = {
        assessmentYear: 'FY2025-26',
        ageCategory: 'below60',
        vda,
      };
      const facts = buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));
      expect(facts.hasCapitalGains).toBe(true);
      expect(recommendItrForm(facts).recommendedForm).toBe('ITR-2');
    }
  });

  it('recommends ITR-2 for multiple house properties', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, hasMultipleHouseProperties: true });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-2 when total income exceeds ₹50,00,000', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, totalIncome: 6000000 });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-2 for non-residents', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, isResidentIndividual: false });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-2 when foreign assets/income are present', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, hasForeignAssetsOrIncome: true });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it.each(['foreign', 'indianUnlisted'] as const)(
    'conservatively recommends ITR-2 for %s employer-share vesting',
    (gainSource) => {
      const input: TaxCalculationInput = {
        assessmentYear: 'FY2025-26',
        ageCategory: 'below60',
        esopRsu: { gainSource, perquisiteValue: 500000 },
      };
      const facts = buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));
      expect(recommendItrForm(facts).recommendedForm).toBe('ITR-2');
      expect(facts.hasForeignAssetsOrIncome).toBe(gainSource === 'foreign');
      expect(facts.hasUnlistedEquityShares).toBe(gainSource === 'indianUnlisted');
    },
  );

  it('does not treat Indian listed employer-share vesting as foreign or unlisted', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      esopRsu: { gainSource: 'indianListed', perquisiteValue: 500000 },
    };
    const facts = buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new'));
    expect(facts.hasForeignAssetsOrIncome).toBe(false);
    expect(facts.hasUnlistedEquityShares).toBe(false);
    expect(recommendItrForm(facts).recommendedForm).toBe('ITR-1');

    const withPresumptiveIncome = {
      ...input,
      businessIncome: {
        presumptive: { scheme: '44AD' as const, digitalReceipts: 1000000 },
      },
    };
    const presumptiveFacts = buildItrRecommenderInput(
      withPresumptiveIncome,
      calculateTaxForRegime(withPresumptiveIncome, 'new'),
    );
    expect(recommendItrForm(presumptiveFacts).recommendedForm).toBe('ITR-4');

    const withSale = {
      ...input,
      esopRsu: { ...input.esopRsu, longTermGain: 200000 },
    };
    const saleFacts = buildItrRecommenderInput(
      withSale,
      calculateTaxForRegime(withSale, 'new'),
    );
    expect(recommendItrForm(saleFacts).recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-3 for business/profession income without presumptive taxation', () => {
    const result = recommendItrForm({ hasBusinessOrProfessionIncome: true });
    expect(result.recommendedForm).toBe('ITR-3');
  });

  it('recommends ITR-4 for presumptive taxation scheme business income', () => {
    const result = recommendItrForm({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: true,
    });
    expect(result.recommendedForm).toBe('ITR-4');
  });

  it('recommends ITR-3 for presumptive business income combined with capital gains', () => {
    const result = recommendItrForm({
      hasBusinessOrProfessionIncome: true,
      isPresumptiveTaxationScheme: true,
      hasCapitalGains: true,
    });
    expect(result.recommendedForm).toBe('ITR-3');
  });

  it('recommends ITR-2 for company directors', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, isCompanyDirector: true });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('recommends ITR-2 for holders of unlisted equity shares', () => {
    const result = recommendItrForm({ hasSalaryIncome: true, hasUnlistedEquityShares: true });
    expect(result.recommendedForm).toBe('ITR-2');
  });

  it('always includes at least one reason', () => {
    const result = recommendItrForm({ hasSalaryIncome: true });
    expect(result.reasons.length).toBeGreaterThan(0);
  });
});
