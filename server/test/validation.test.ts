import { describe, expect, it } from 'vitest';
import {
  ValidationError,
  validateCountryTaxComparisonInput,
  validateInternationalTaxCalculationInput,
  validateItrRecommenderInput,
  validateItrTaxpayerDetails,
  validateTaxCalculationInput,
  validateTaxesPaidBreakdown,
} from '../src/validation';

function baseTaxpayer(overrides: Record<string, unknown> = {}) {
  return {
    pan: 'ABCDE1234F',
    lastName: 'Doe',
    dateOfBirth: '1990-05-15',
    ...overrides,
  };
}

describe('validateTaxesPaidBreakdown', () => {
  it('returns undefined when no breakdown is provided', () => {
    expect(validateTaxesPaidBreakdown(undefined)).toBeUndefined();
    expect(validateTaxesPaidBreakdown(null)).toBeUndefined();
  });

  it('rejects non-object input', () => {
    expect(() => validateTaxesPaidBreakdown('120000')).toThrow(ValidationError);
    expect(() => validateTaxesPaidBreakdown(120000)).toThrow(ValidationError);
  });

  it('rejects array input', () => {
    expect(() => validateTaxesPaidBreakdown([1, 2, 3])).toThrow(ValidationError);
  });

  it('rejects negative amounts', () => {
    expect(() => validateTaxesPaidBreakdown({ tds: -1 })).toThrow(ValidationError);
  });

  it('rejects non-finite amounts', () => {
    expect(() => validateTaxesPaidBreakdown({ tcs: Number.NaN })).toThrow(ValidationError);
    expect(() => validateTaxesPaidBreakdown({ advanceTax: Number.POSITIVE_INFINITY })).toThrow(
      ValidationError,
    );
  });

  it('rejects non-number amounts', () => {
    expect(() => validateTaxesPaidBreakdown({ selfAssessmentTax: '500' })).toThrow(
      ValidationError,
    );
  });

  it('maps all four fields on success', () => {
    expect(
      validateTaxesPaidBreakdown({
        tds: 100000,
        tcs: 5000,
        advanceTax: 10000,
        selfAssessmentTax: 5000,
      }),
    ).toEqual({
      tds: 100000,
      tcs: 5000,
      advanceTax: 10000,
      selfAssessmentTax: 5000,
    });
  });

  it('leaves omitted fields undefined', () => {
    expect(validateTaxesPaidBreakdown({ tds: 100000 })).toEqual({
      tds: 100000,
      tcs: undefined,
      advanceTax: undefined,
      selfAssessmentTax: undefined,
    });
  });
});

describe('validateItrTaxpayerDetails', () => {
  it('accepts a valid date of birth', () => {
    expect(validateItrTaxpayerDetails(baseTaxpayer()).dateOfBirth).toBe('1990-05-15');
  });

  it('rejects a calendar date that does not exist', () => {
    expect(() =>
      validateItrTaxpayerDetails(baseTaxpayer({ dateOfBirth: '1990-02-31' })),
    ).toThrow(ValidationError);
  });

  it('rejects an out-of-range month/day', () => {
    expect(() =>
      validateItrTaxpayerDetails(baseTaxpayer({ dateOfBirth: '1990-99-99' })),
    ).toThrow(ValidationError);
  });
});

describe('validateItrRecommenderInput', () => {
  it('accepts the business-loss carry-forward flag', () => {
    expect(
      validateItrRecommenderInput({ hasBusinessLossesToCarryForward: true }),
    ).toMatchObject({ hasBusinessLossesToCarryForward: true });
  });

  it('rejects a non-boolean business-loss carry-forward flag', () => {
    expect(() =>
      validateItrRecommenderInput({ hasBusinessLossesToCarryForward: 'true' }),
    ).toThrow('hasBusinessLossesToCarryForward must be a boolean');
  });
});

describe('validateCountryTaxComparisonInput', () => {
  it('keeps only the comparison fields, ignoring client-supplied exchange rates', () => {
    expect(
      validateCountryTaxComparisonInput({
        annualIncome: 80000,
        currency: 'EUR',
        countries: ['ireland', 'netherlands'],
        usState: 'NY',
        exchangeRates: { base: 'EUR', rates: { EUR: 1, USD: 100 } },
      }),
    ).toEqual({
      annualIncome: 80000,
      currency: 'EUR',
      countries: ['ireland', 'netherlands'],
      usState: 'NY',
    });
  });

  it('rejects an invalid income, currency, country list or US state', () => {
    const valid = { annualIncome: 50000, currency: 'USD' };
    for (const body of [
      null,
      { ...valid, annualIncome: -1 },
      { ...valid, annualIncome: '50000' },
      { ...valid, currency: 'JPY' },
      { ...valid, countries: [] },
      { ...valid, countries: 'us' },
      { ...valid, countries: ['us', 'france'] },
      { ...valid, usState: 'ZZ' },
    ]) {
      expect(() => validateCountryTaxComparisonInput(body)).toThrow(ValidationError);
    }
  });
});

describe('validateTaxCalculationInput investor and residency fields', () => {
  const base = { assessmentYear: 'FY2025-26', ageCategory: 'below60' };

  it('validates salary perquisite and profits-in-lieu fields', () => {
    const input = {
      ...base,
      salary: {
        basic: 100,
        hraReceived: 20,
        rentPaid: 10,
        cityType: 'metro',
        lta: 5,
        specialAllowance: 15,
        perquisites: 50,
        profitsInLieu: 25,
      },
    };
    expect(validateTaxCalculationInput(input)).toEqual(input);
  });

  it.each([
    { salary: { perquisites: -1 } },
    { salary: { profitsInLieu: -1 } },
    { salary: { perquisites: '50000' } },
    { salary: { profitsInLieu: '10000' } },
    { salary: { perquisites: Number.NaN } },
  ])('rejects malformed salary perquisites/profits in lieu %j', (fields) => {
    expect(() => validateTaxCalculationInput({ ...base, ...fields })).toThrow(ValidationError);
  });

  it('accepts signed trading results and foreign entries', () => {
    const input = {
      ...base,
      residency: 'rnor',
      businessIncome: { fnoProfitOrLoss: -50000, hasTradingActivity: true },
      vda: { gains: 1000 },
      broughtForwardLosses: [{ incurredIn: 'FY2023-24', kind: 'business', amount: 10 }],
      foreignIncome: [{ country: 'US', head: 'dividend', amount: 100, taxPaid: 25 }],
      foreignAssets: [{ country: 'US', kind: 'esopRsu', description: 'Employer shares' }],
      esopRsu: { gainSource: 'indianUnlisted', longTermGain: 100 },
    };
    expect(validateTaxCalculationInput(input)).toEqual(input);
  });

  it('continues accepting legacy employer-share gains without a source', () => {
    const input = {
      ...base,
      residency: 'nonResident',
      esopRsu: { longTermGain: 100 },
    };
    expect(validateTaxCalculationInput(input).esopRsu).toEqual(input.esopRsu);
  });

  it('accepts Indian listed employer-share gains', () => {
    const input = {
      ...base,
      esopRsu: { gainSource: 'indianListed', longTermGain: 100 },
    };
    expect(validateTaxCalculationInput(input)).toEqual(input);
  });

  it.each([
    { residency: 'tourist' },
    { businessIncome: { fnoProfitOrLoss: Number.NaN } },
    { businessIncome: { hasTradingActivity: 'true' } },
    { businessIncome: { presumptive: { scheme: '44AE' } } },
    { vda: { gains: -1 } },
    { capitalGains: { shortTermLoss: -1 } },
    { broughtForwardLosses: [{ incurredIn: '2023', kind: 'business', amount: 10 }] },
    { foreignIncome: [{ country: 'US', head: 'salary' }] },
    { foreignAssets: 'none' },
    { foreignAssets: [undefined] },
    { esopRsu: { gainSource: 'domestic', longTermGain: 100 } },
  ])('rejects %j', (fields) => {
    expect(() => validateTaxCalculationInput({ ...base, ...fields })).toThrow(ValidationError);
  });
});

describe('validateInternationalTaxCalculationInput country fields', () => {
  it.each(['dependentsUnder17', 'otherDependents'])('rejects invalid US counts in %s', (field) => {
    for (const value of [1.5, 0.1, -1, Number.NaN, Number.POSITIVE_INFINITY, '2', null]) {
      expect(() =>
        validateInternationalTaxCalculationInput({
          country: 'us',
          annualIncome: 50000,
          [field]: value,
        }),
      ).toThrow(`${field} must be a non-negative integer`);
    }
  });

  it('accepts omitted, zero and positive whole US dependent counts without restricting amounts', () => {
    for (const counts of [
      {},
      { dependentsUnder17: 0, otherDependents: 0 },
      { dependentsUnder17: 2, otherDependents: 1 },
    ]) {
      const input = {
        country: 'us',
        annualIncome: 50000.5,
        bonus: 100.25,
        localTaxRate: 1.5,
        ...counts,
      };
      expect(validateInternationalTaxCalculationInput(input)).toEqual(input);
    }
  });

  it.each([
    { country: 'uk', marriageAllowance: 'both' },
    { country: 'uk', scottishTaxpayer: 'yes' },
    { country: 'uk', selfEmploymentIncome: -1 },
    { country: 'ireland', reducedUsc: 1 },
    { country: 'ireland', medicalCard: 1 },
    { country: 'ireland', aged70OrOver: 1 },
    { country: 'us', state: 'CA', locality: 'NY-NYC' },
    { country: 'us', locality: 'NY-NYC' },
    { country: 'us', localTaxRate: 50 },
    { country: 'us', localTaxBase: 'investmentIncome' },
    { country: 'us', filingStatus: 'other' },
  ])('rejects %j', (fields) => {
    expect(() =>
      validateInternationalTaxCalculationInput({ annualIncome: 50000, ...fields }),
    ).toThrow(ValidationError);
  });

  it('accepts a listed locality', () => {
    const input = { country: 'us', annualIncome: 50000, state: 'NY', locality: 'NY-NYC' };
    expect(validateInternationalTaxCalculationInput(input)).toEqual(input);
  });

  it('accepts a supported custom local tax base', () => {
    const input = {
      country: 'us',
      annualIncome: 50000,
      localTaxRate: 1.5,
      localTaxBase: 'earnedIncome',
    };
    expect(validateInternationalTaxCalculationInput(input)).toEqual(input);
  });
});
