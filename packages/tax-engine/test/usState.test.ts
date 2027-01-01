import { describe, expect, it } from 'vitest';
import {
  US_STATE_TAX_CONFIGS,
  calculateUsStateTax,
  listUsStates,
} from '../src/calculators/usState';
import type { UsState } from '../src/types';

describe('calculateUsStateTax', () => {
  it('returns zero tax for states with no individual income tax', () => {
    for (const state of ['AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WA', 'WY'] as UsState[]) {
      expect(calculateUsStateTax(150000, state).stateTax).toBe(0);
    }
  });

  it('applies a flat rate after the state deduction', () => {
    // Colorado 2026: 4.4% flat on 100,000 - 16,100 = 83,900.
    const result = calculateUsStateTax(100000, 'CO');
    expect(result.stateDeduction).toBe(16100);
    expect(result.stateTaxableIncome).toBe(83900);
    expect(result.stateTax).toBeCloseTo(3691.6, 2);
  });

  it('applies graduated brackets after the standard deduction and personal exemption', () => {
    // New York 2026: 100,000 - 8,000 = 92,000 taxable.
    const result = calculateUsStateTax(100000, 'NY');
    expect(result.stateTaxableIncome).toBe(92000);
    expect(result.stateTax).toBeCloseTo(4859.75, 2);
  });

  it('never produces a negative taxable income or tax', () => {
    const result = calculateUsStateTax(1000, 'CA');
    expect(result.stateTaxableIncome).toBe(0);
    expect(result.stateTax).toBe(0);
    expect(calculateUsStateTax(-5000, 'CA').stateTax).toBe(0);
  });

  it('lists all 50 states plus DC sorted by name', () => {
    const states = listUsStates();
    expect(states).toHaveLength(51);
    expect(states[0].name).toBe('Alabama');
    expect(states.map((s) => s.name)).toEqual([...states.map((s) => s.name)].sort());
  });

  it('defines non-overlapping, ascending brackets for every state', () => {
    for (const [code, config] of Object.entries(US_STATE_TAX_CONFIGS)) {
      for (const [status, brackets] of Object.entries(config.brackets)) {
        let previousTo = 0;
        for (const bracket of brackets) {
          expect(`${code}:${status}:${bracket.from}`).toBe(`${code}:${status}:${previousTo}`);
          if (bracket.to !== null) expect(bracket.to).toBeGreaterThan(bracket.from);
          expect(bracket.rate).toBeGreaterThanOrEqual(0);
          previousTo = bracket.to ?? previousTo;
        }
        if (brackets.length > 0) {
          expect(brackets[brackets.length - 1].to).toBeNull();
        }
      }
    }
  });

  it('matches published 2026 single-filer figures', () => {
    // Utah and Georgia: paychecknet.com. Oklahoma: published USD 2,830 on 75,000 of wages.
    expect(calculateUsStateTax(100000, 'UT').stateTax).toBe(4450);
    expect(calculateUsStateTax(50000, 'GA').stateTax).toBeCloseTo(1746.5, 2);
    expect(calculateUsStateTax(75000, 'OK').stateTax).toBeCloseTo(2829.5, 2);
    // Rhode Island 2026 schedule: 8,035.88 on 186,450 of taxable income.
    expect(calculateUsStateTax(186450 + 11200 + 5250, 'RI').stateTax).toBeCloseTo(8035.88, 1);
    // West Virginia Code 11-21-4j: 632.50 on 25,000 of taxable income.
    expect(calculateUsStateTax(27000, 'WV').stateTax).toBeCloseTo(632.5, 2);
  });

  it('uses the brackets and deductions of the filing status', () => {
    // California Schedule Z: 3,739.45 at 102,356 of taxable income.
    expect(calculateUsStateTax(102356 + 11800, 'CA', 'headOfHousehold').stateTax).toBeCloseTo(
      3739.45,
      1,
    );
    // A joint couple pays exactly twice the single tax on half the income in California.
    expect(calculateUsStateTax(300000, 'CA', 'marriedJoint').stateTax).toBeCloseTo(
      2 * calculateUsStateTax(150000, 'CA').stateTax,
      0,
    );
  });

  it('phases out the Wisconsin deduction and Utah credit with income', () => {
    expect(calculateUsStateTax(20000, 'WI').stateDeduction).toBe(14660);
    expect(calculateUsStateTax(136500, 'WI').stateDeduction).toBe(700);
    expect(calculateUsStateTax(18000, 'UT').stateTax).toBe(0);
  });
});
