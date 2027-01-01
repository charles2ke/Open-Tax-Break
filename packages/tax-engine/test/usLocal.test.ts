import { describe, expect, it } from 'vitest';
import { calculateUsTax } from '../src/calculators/us';
import { calculateUsLocalTax, listUsLocalities } from '../src/calculators/usLocal';

const base = { stateTaxableIncome: 70000, earnedIncome: 0, grossIncome: 0, stateTax: 0 };

describe('US local income tax', () => {
  it('matches the published New York City figure for 70,000 of taxable income', () => {
    // The published schedule rounds its base amounts to whole dollars.
    expect(Math.abs(calculateUsLocalTax('NY-NYC', base) - 2588.2)).toBeLessThan(0.5);
  });

  it('charges Yonkers on the state tax and Philadelphia on earnings', () => {
    expect(calculateUsLocalTax('NY-YONKERS', { ...base, stateTax: 1000 })).toBe(167.5);
    // Published: a Philadelphia resident earning 70,000 pays about 2,615.
    const amount = calculateUsLocalTax('PA-PHILADELPHIA', { ...base, earnedIncome: 70000 });
    expect(amount).toBeCloseTo(2614.5, 2);
  });

  it('applies Detroit resident personal exemptions for 2026', () => {
    const detroitBase = { ...base, grossIncome: 78000 };
    expect(calculateUsLocalTax('MI-DETROIT', { ...detroitBase, grossIncome: 500 })).toBe(0);
    expect(calculateUsLocalTax('MI-DETROIT', detroitBase)).toBeCloseTo(1857.6, 2);
    expect(calculateUsLocalTax('MI-DETROIT', detroitBase, 'marriedJoint')).toBeCloseTo(1843.2, 2);
    expect(
      calculateUsLocalTax(
        'MI-DETROIT',
        { ...detroitBase, dependentsUnder17: 1, otherDependents: 1 },
        'single',
      ),
    ).toBeCloseTo(1828.8, 2);
  });

  it('passes filing status and dependents to Detroit in the US calculation', () => {
    const input = {
      country: 'us',
      annualIncome: 500,
      state: 'MI',
      locality: 'MI-DETROIT',
    } as const;
    expect(calculateUsTax(input).localTax ?? 0).toBe(0);
    expect(
      calculateUsTax({ ...input, annualIncome: 5000, filingStatus: 'marriedJoint', dependentsUnder17: 1 }).localTax,
    ).toBe(76.8);
  });

  it('covers all 24 Maryland jurisdictions', () => {
    expect(listUsLocalities('MD')).toHaveLength(24);
  });

  it('adds the local tax to the US total', () => {
    const input = { country: 'us', annualIncome: 78000, state: 'NY' } as const;
    const withoutLocal = calculateUsTax(input);
    const withLocal = calculateUsTax({ ...input, locality: 'NY-NYC' });
    expect(withLocal.totalTaxLiability - withoutLocal.totalTaxLiability).toBeCloseTo(2588.37, 2);
  });

  it('ignores a locality outside the chosen state and applies a custom rate', () => {
    const input = { country: 'us', annualIncome: 51000, state: 'IN' } as const;
    const withoutLocal = calculateUsTax(input).totalTaxLiability;
    expect(calculateUsTax({ ...input, locality: 'NY-NYC' }).totalTaxLiability).toBe(withoutLocal);
    const custom = calculateUsTax({ ...input, localTaxRate: 2 });
    expect(custom.totalTaxLiability - withoutLocal).toBeCloseTo(1000, 2);
  });

  it('applies custom local rates to the selected base, including investment income only when applicable', () => {
    const input = {
      country: 'us',
      annualIncome: 50000,
      interestIncome: 10000,
      localTaxRate: 2,
    } as const;
    const earnedIncomeTax = calculateUsTax({ ...input, localTaxBase: 'earnedIncome' }).localTax;
    const grossIncomeTax = calculateUsTax({ ...input, localTaxBase: 'grossIncome' }).localTax;

    expect(earnedIncomeTax).toBe(1000);
    expect(grossIncomeTax).toBe(1200);
  });
});
