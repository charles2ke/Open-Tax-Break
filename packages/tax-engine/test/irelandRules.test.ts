import { describe, expect, it } from 'vitest';
import {
  calculateIrelandTax,
  irelandUsc,
  irelandWeeklyPrsi,
  irelandWeeklyPrsiCredit,
} from '../src/calculators/ireland';

describe('Ireland tapered PRSI credit', () => {
  // Department of Social Protection, SW14 2026: weekly earnings of EUR 377.
  it('matches the published SW14 worked example', () => {
    expect(irelandWeeklyPrsiCredit(377)).toBeCloseTo(7.83, 1);
    expect(irelandWeeklyPrsi(377, 0.042)).toBeCloseTo(8.0, 1);
    expect(irelandWeeklyPrsi(377, 0.0435)).toBeCloseTo(8.57, 1);
  });

  it('gives the full credit at EUR 352.01 and none above EUR 424', () => {
    expect(irelandWeeklyPrsi(352)).toBe(0);
    expect(irelandWeeklyPrsi(352.01, 0.042)).toBeCloseTo(2.78, 2);
    expect(irelandWeeklyPrsiCredit(424)).toBeCloseTo(0, 1);
    expect(irelandWeeklyPrsiCredit(424.01)).toBe(0);
  });

  it('reports the annual credit in the breakdown', () => {
    const { ireland } = calculateIrelandTax({ country: 'ireland', annualIncome: 377 * 52 });
    expect(ireland.prsiCredit).toBeCloseTo(7.835 * 52, 1);
    expect(ireland.prsi).toBeCloseTo(377 * 52 * 0.042375 - 7.835 * 52, 1);
  });
});

describe('Ireland reduced USC', () => {
  it('applies 0.5% then 2% up to EUR 60,000 and the standard rates above it', () => {
    expect(irelandUsc(40000, true)).toBeCloseTo(12012 * 0.005 + 27988 * 0.02, 2);
    expect(irelandUsc(60000, true)).toBeLessThan(irelandUsc(60000));
    expect(irelandUsc(60001, true)).toBe(irelandUsc(60001));
  });
});
