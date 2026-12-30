import { describe, expect, it } from 'vitest';
import { reconcile } from '../src';
import {
  applyCapitalGainsImport,
  applyForm26ASSummary,
  setManualCapitalLoss,
} from '../../../client/src/imports';
import { initialFormState, toTaxCalculationInput } from '../../../client/src/formTypes';
import type { CapitalGainsStatementSummary, Form26ASSummary } from '../src';
import type { FormState } from '../../../client/src/formTypes';

function statement(
  assetClass: 'equity' | 'other',
  india: CapitalGainsStatementSummary['india'],
): CapitalGainsStatementSummary {
  return {
    format: 'test',
    currency: 'INR',
    trades: [
      {
        security: 'TEST',
        proceeds: 100,
        proceedsReported: true,
        cost: 100,
        gain: 0,
        term: 'short',
        assetClass,
      },
    ],
    india,
    us: { shortTermGains: 0, longTermGains: 0 },
    trading: { fno: 0, intraday: 0 },
    vda: { gains: 0, losses: 0, saleConsideration: 0, tdsDeducted: 0 },
    warnings: [],
  };
}

describe('client statement imports', () => {
  it('updates only covered classes and replaces imported losses after manual edits and reimports', () => {
    let form: FormState = {
      ...initialFormState,
      capitalGains: {
        ...initialFormState.capitalGains,
        otherSTCG: 900,
        otherLTCG: 800,
        shortTermLoss: 25,
        longTermLoss: 30,
      },
      capitalGainsLosses: {
        manual: { shortTerm: 25, longTerm: 30 },
        imported: {
          equity: { shortTerm: 0, longTerm: 0 },
          other: { shortTerm: 0, longTerm: 0 },
        },
      },
    };

    form = applyCapitalGainsImport(
      form,
      statement('equity', { equitySTCG: -40, equityLTCG: -100, otherSTCG: 0, otherLTCG: 0 }),
    );
    expect(form.capitalGains).toMatchObject({
      equitySTCG: 0,
      equityLTCG: 0,
      otherSTCG: 900,
      otherLTCG: 800,
      shortTermLoss: 65,
      longTermLoss: 130,
    });

    form = setManualCapitalLoss(form, 'shortTerm', 0);
    expect(form.capitalGainsLosses.manual.shortTerm).toBe(0);
    expect(form.capitalGains.shortTermLoss).toBe(40);
    form = applyCapitalGainsImport(
      form,
      statement('other', { equitySTCG: 0, equityLTCG: 0, otherSTCG: -20, otherLTCG: 300 }),
    );
    expect(form.capitalGains.shortTermLoss).toBe(60);

    form = applyCapitalGainsImport(
      form,
      statement('equity', { equitySTCG: 200, equityLTCG: -50, otherSTCG: 0, otherLTCG: 0 }),
    );
    expect(form.capitalGains).toMatchObject({
      equitySTCG: 200,
      otherSTCG: 0,
      otherLTCG: 300,
      shortTermLoss: 20,
      longTermLoss: 80,
    });
    expect(toTaxCalculationInput(form).capitalGains).toMatchObject({
      shortTermLoss: 20,
      longTermLoss: 80,
    });
  });

  it('preserves entered VDA totals from Form 26AS and still reports reconciliation differences', () => {
    const form26as: Form26ASSummary = {
      salaryIncome: 0,
      interestIncome: 0,
      dividendIncome: 0,
      otherIncome: 0,
      advanceAndSelfAssessmentTax: 0,
      totalTaxPaid: 500,
      vdaSaleConsideration: 500,
      vdaTaxDeducted: 500,
      sections: [{ section: '194S', amountPaid: 500, taxDeducted: 500 }],
    };
    const original = {
      ...initialFormState,
      vda: { ...initialFormState.vda, saleConsideration: 900, tdsDeducted: 20 },
    };
    const imported = applyForm26ASSummary(original, form26as);

    expect(imported.vda).toMatchObject({ saleConsideration: 900, tdsDeducted: 20 });
    const mismatchFields = reconcile(toTaxCalculationInput(imported), { form26as }).map(
      (issue) => issue.field,
    );
    expect(mismatchFields).toContain('vdaConsideration');
    expect(mismatchFields).toContain('vdaTds');

    const emptyVda = applyForm26ASSummary(initialFormState, form26as);
    expect(emptyVda.vda).toMatchObject({ saleConsideration: 500, tdsDeducted: 500 });
  });
});
