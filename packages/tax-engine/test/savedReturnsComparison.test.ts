import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SavedReturnsComparison } from '../../../client/src/components/SavedReturnsComparison';
import type { SavedTaxReturn } from '../../../client/src/api';
import { compareRegimes } from '../src/calculators/compare';
import type { TaxCalculationInput } from '../src/types';

function savedReturn(id: number, input: TaxCalculationInput): SavedTaxReturn {
  return {
    id,
    assessmentYear: input.assessmentYear,
    label: `Return ${id}`,
    input,
    result: compareRegimes(input),
    efilingStatus: null,
    efilingAckNumber: null,
    createdAt: `2026-01-0${id}`,
    updatedAt: `2026-01-0${id}`,
  };
}

function row(markup: string, label: string): string {
  return (
    markup.match(
      new RegExp(`<tr[^>]*>[^<]*<td[^>]*>[^<]*</td><td[^>]*>${label}</td>.*?</tr>`),
    )?.[0] ?? ''
  );
}

describe('saved returns comparison', () => {
  it('displays pure VDA income and capital gains remaining after loss set-off', () => {
    const vda = savedReturn(1, {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      vda: { gains: 100000 },
    });
    const gains = savedReturn(2, {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      otherIncome: { otherIncome: 500000 },
      capitalGains: {
        equitySTCG: 100000,
        otherSTCG: 100000,
        equityLTCG: 200000,
        shortTermLoss: 125000,
      },
    });
    const recommended = gains.result[gains.result.recommendedRegime];
    expect(recommended.capitalGains.equitySTCG).toBe(75000);
    expect(recommended.capitalGains.otherSTCG).toBe(0);
    expect(recommended.effectiveTaxRate).toBeCloseTo(
      (recommended.totalTaxLiability / 775000) * 100,
    );
    const markup = renderToStaticMarkup(
      createElement(SavedReturnsComparison, { returns: [vda, gains] }),
    );
    expect(row(markup, 'Return 1')).toContain('₹1,00,000');
    expect(row(markup, 'Return 1')).toContain('31.20%');
    expect(row(markup, 'Return 2')).toContain('₹7,75,000');
  });

  it('shows the effective-rate income base, including special gains and VDA once', () => {
    const current = savedReturn(1, {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      otherIncome: { otherIncome: 100000 },
      capitalGains: { equitySTCG: 100000, equityLTCG: 200000, otherSTCG: 50000, otherLTCG: 80000 },
      vda: { gains: 100000 },
    });
    const recommended = current.result[current.result.recommendedRegime];
    expect(recommended.grossTotalIncome).toBe(150000);
    expect(recommended.effectiveTaxRate).toBeCloseTo(
      (recommended.totalTaxLiability / 630000) * 100,
    );
    const markup = renderToStaticMarkup(
      createElement(SavedReturnsComparison, {
        returns: [current, savedReturn(2, { assessmentYear: 'FY2024-25', ageCategory: 'below60' })],
      }),
    );
    expect(row(markup, 'Return 1')).toContain('₹6,30,000');
    expect(row(markup, 'Return 1')).toContain(`${recommended.effectiveTaxRate.toFixed(2)}%`);
    expect(row(markup, 'Return 2')).toContain('₹0');
  });

  it('does not re-add pre-115BBH VDA, including amounts lost to set-off', () => {
    const earlier = savedReturn(1, {
      assessmentYear: 'FY2021-22',
      ageCategory: 'below60',
      vda: { gains: 600000 },
      businessIncome: { fnoProfitOrLoss: -400000 },
      capitalGains: { equityLTCG: 75000, otherSTCG: 50000 },
    });
    const recommended = earlier.result[earlier.result.recommendedRegime];
    expect(recommended.grossTotalIncome).toBe(250000);
    expect(recommended.effectiveTaxRate).toBeCloseTo(
      (recommended.totalTaxLiability / 325000) * 100,
    );
    const oldSnapshot = savedReturn(2, {
      assessmentYear: 'FY2022-23',
      ageCategory: 'below60',
      capitalGains: { equitySTCG: 100000 },
    });
    delete oldSnapshot.result.old.vda;
    delete oldSnapshot.result.new.vda;
    const markup = renderToStaticMarkup(
      createElement(SavedReturnsComparison, {
        returns: [earlier, oldSnapshot],
      }),
    );
    expect(row(markup, 'Return 1')).toContain('₹3,25,000');
    expect(row(markup, 'Return 2')).toContain('₹1,00,000');
  });
});
