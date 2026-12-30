import { describe, expect, it } from 'vitest';
import { reconcile } from '../src';
import {
  applyCapitalGainsImport,
  applyForm26ASSummary,
  setManualCapitalLoss,
} from '../../../client/src/imports';
import { changeUsState } from '../../../client/src/usForm';
import { initialFormState, toTaxCalculationInput } from '../../../client/src/formTypes';
import { applyForm16 } from '../../../client/src/components/Form16Upload';
import { applyAis } from '../../../client/src/components/AisUpload';
import type { AisSummary, CapitalGainsStatementSummary, Form16Summary, Form26ASSummary } from '../src';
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

  describe('US form state changes', () => {
    it('clears the previous locality and custom local tax rate while preserving other inputs', () => {
      const form = {
        state: 'NY' as const,
        locality: 'NY-NYC' as const,
        localTaxRate: 1.5,
        annualIncome: 85000,
      };

      expect(changeUsState(form, 'PA')).toEqual({
        state: 'PA',
        locality: '',
        localTaxRate: 0,
        annualIncome: 85000,
      });
    });

    it('clears a custom local tax rate when the state is changed to None', () => {
      const form = {
        state: 'NY' as const,
        locality: '' as const,
        localTaxRate: 1.5,
        annualIncome: 85000,
      };

      expect(changeUsState(form, '')).toEqual({
        state: '',
        locality: '',
        localTaxRate: 0,
        annualIncome: 85000,
      });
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

  it('fills Form 16 and AIS only into empty salary fields and never subtracts ESOP overlap', () => {
    const form16: Form16Summary = {
      financialYear: 'FY2025-26',
      salary: 1750000,
      perquisites: 50000,
      profitsInLieu: 100000,
      grossSalary: 1900000,
      hraExemption: 120000,
      deductions: {
        section80C: 150000,
        section80CCD1B: 50000,
        section80D: 22000,
        section80E: 0,
        section80G: 5000,
      },
      taxDeducted: 160000,
      warnings: [],
    };
    const ais: AisSummary = {
      records: [],
      totals: {
        salary: 1900000,
        savingsInterest: 0,
        otherInterest: 0,
        dividend: 0,
        rent: 0,
        businessReceipts: 0,
        securitiesSale: 0,
        vda: 0,
        other: 0,
      },
      taxDeducted: 160000,
      vdaTaxDeducted: 0,
      warnings: [],
    };

    const filledForm16 = applyForm16(initialFormState, form16);
    expect(filledForm16.salary).toMatchObject({
      specialAllowance: 1750000,
      perquisites: 50000,
      profitsInLieu: 100000,
    });

    const withEsop = {
      ...initialFormState,
      esopRsu: { ...initialFormState.esopRsu, perquisiteValue: 50000 },
    };
    expect(applyForm16(withEsop, form16).salary).toEqual(withEsop.salary);
    expect(applyAis(withEsop, ais).salary).toEqual(withEsop.salary);
  });
});
