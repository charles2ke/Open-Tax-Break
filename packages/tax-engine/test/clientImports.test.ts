import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  calculateTaxForRegime,
  buildItrRecommenderInput,
  recommendItrForm,
  parseAis,
  parseCapitalGainsStatement,
  parseForm26AS,
  compareRegimes,
  generateItrJson,
  reconcile,
} from '../src';
import {
  applyCapitalGainsImport,
  applyForm26ASSummary,
  setManualCapitalLoss,
} from '../../../client/src/imports';
import {
  CapitalGainsSection,
  updateVdaReviewStatus,
} from '../../../client/src/components/CapitalGainsSection';
import { VdaSection } from '../../../client/src/components/VdaSection';
import { changeUsState } from '../../../client/src/usForm';
import {
  hasUnclassifiedEsopShares,
  initialFormState,
  toTaxCalculationInput,
} from '../../../client/src/formTypes';
import {
  applyForm16,
  Form16Upload,
  form16YearMismatchWarning,
} from '../../../client/src/components/Form16Upload';
import {
  aisYearMismatchWarning,
  aisYearMismatchWarnings,
  applyAis,
  AisUpload,
} from '../../../client/src/components/AisUpload';
import type { AisSummary, CapitalGainsStatementSummary, Form16Summary, Form26ASSummary } from '../src';
import type { FormState } from '../../../client/src/formTypes';

describe('import activity and absent income', () => {
  it('retains the selected year and surfaces current and replaced AIS year mismatches', () => {
    const ais = parseAis('"Financial Year","2025-26"\nDescription,Amount\nSalary,1000000');
    expect(ais.financialYear).toBe('FY2025-26');
    expect(applyAis(initialFormState, ais).assessmentYear).toBe(initialFormState.assessmentYear);
    expect(aisYearMismatchWarning(ais.financialYear, initialFormState.assessmentYear)).toBe(
      'This AIS is for FY2025-26, but the selected financial year is FY2026-27. The selected year was left unchanged.',
    );
    expect(aisYearMismatchWarning('FY2020-21', initialFormState.assessmentYear)).toContain(
      'which is not supported',
    );
    expect(aisYearMismatchWarning('FY2026-27', 'FY2026-27')).toBeUndefined();

    const historicalWarnings = aisYearMismatchWarnings(
      ['FY2024-25', 'FY2025-26', 'FY2025-26'],
      'FY2026-27',
    );
    const markup = renderToStaticMarkup(
      createElement(AisUpload, {
        assessmentYear: 'FY2026-27',
        historicalFinancialYears: ['FY2024-25', 'FY2025-26'],
        historicalYearWarnings: [],
        summary: ais,
        showSummary: true,
        onSummaryVisibilityChange: () => {},
        onChange: () => {},
        onImport: () => {},
        onPendingChange: () => {},
      }),
    );
    expect(markup).toContain(
      'This AIS is for FY2024-25, but the selected financial year is FY2026-27.',
    );
    expect(markup).toContain(
      'This AIS is for FY2025-26, but the selected financial year is FY2026-27.',
    );
    expect(historicalWarnings).toHaveLength(2);
    const hiddenSummary = renderToStaticMarkup(
      createElement(AisUpload, {
        assessmentYear: 'FY2026-27',
        historicalFinancialYears: ['FY2025-26'],
        historicalYearWarnings: [],
        summary: ais,
        showSummary: false,
        onSummaryVisibilityChange: () => {},
        onChange: () => {},
        onImport: () => {},
        onPendingChange: () => {},
      }),
    );
    expect(hiddenSummary).toContain('This AIS is for FY2025-26');
    expect(hiddenSummary).not.toContain('Salary:');

    const conflictingAis = parseAis(
      'Description,Financial Year,Amount\nSalary,2025-26,1000000\nDividend,2024-25,5000',
    );
    const laterAis = parseAis('Financial Year,2026-27\nDescription,Amount\nSalary,500000');
    const afterLaterUpload = renderToStaticMarkup(
      createElement(AisUpload, {
        assessmentYear: 'FY2026-27',
        historicalFinancialYears: [],
        historicalYearWarnings: conflictingAis.warnings.filter((warning) =>
          warning.startsWith('The AIS contains conflicting financial years'),
        ),
        summary: laterAis,
        showSummary: true,
        onSummaryVisibilityChange: () => {},
        onChange: () => {},
        onImport: () => {},
        onPendingChange: () => {},
      }),
    );
    expect(afterLaterUpload).toContain(
      'The AIS contains conflicting financial years (FY2024-25, FY2025-26); no year was selected.',
    );
  });

  it('preserves AIS income and manual other income when Form 26AS has no matching totals', () => {
    const original = {
      ...initialFormState,
      otherIncome: { ...initialFormState.otherIncome, otherIncome: 8000 },
    };
    const ais = parseAis('Description,Amount\nInterest,25000\nDividend,10000');
    const form26as = parseForm26AS('192^1000000^100000');
    const aisFirst = applyForm26ASSummary(applyAis(original, ais), form26as);
    const form26asFirst = applyAis(applyForm26ASSummary(original, form26as), ais);
    expect(aisFirst.otherIncome).toEqual(form26asFirst.otherIncome);
    expect(aisFirst.otherIncome).toMatchObject({
      otherInterest: 25000, dividendIncome: 10000, otherIncome: 8000,
    });
    const reported = applyForm26ASSummary(aisFirst, {
      ...form26as, interestIncome: 30000, dividendIncome: 12000, otherIncome: 9000,
    });
    expect(reported.otherIncome).toMatchObject({
      otherInterest: 30000, dividendIncome: 12000, otherIncome: 9000,
    });
  });

  it.each(['F&O', 'Intraday'])('retains offsetting %s business activity through input and export', (kind) => {
    const summary = parseCapitalGainsStatement(
      `Symbol,Asset Type,Gain\nA,${kind},50000\nB,${kind},-50000`,
    );
    const form = applyCapitalGainsImport(initialFormState, summary);
    expect(form.business.hasTradingActivity).toBe(true);
    expect(form.business.fnoProfitOrLoss).toBe(0);
    expect(form.business.intradayProfitOrLoss).toBe(0);
    const input = toTaxCalculationInput(form);
    expect(input.businessIncome?.hasTradingActivity).toBe(true);
    const result = compareRegimes(input);
    expect(recommendItrForm(buildItrRecommenderInput(input, result.new)).recommendedForm).toBe('ITR-3');
    for (const form of ['ITR-1', 'ITR-4'] as const) {
      expect(() => generateItrJson({
        form, input, result, assessmentYear: input.assessmentYear,
        taxpayer: { pan: 'ABCDE1234F', lastName: 'Kumar', dateOfBirth: '1990-01-01', place: 'Delhi' },
      })).toThrow('cannot report');
    }
    const unrelated = applyCapitalGainsImport(form, statement('equity', {
      equitySTCG: 100, equityLTCG: 0, otherSTCG: 0, otherLTCG: 0,
    }));
    expect(unrelated.business.hasTradingActivity).toBe(true);
  });
});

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
  it('shows the persistent crypto review reminder in capital gains and crypto steps', () => {
    const commonProps = {
      form: initialFormState,
      onChange: () => {},
      reviewStatus: { gainLossTotals: true, saleConsideration: true },
      onReviewConfirmed: () => {},
    };
    const cryptoStep = renderToStaticMarkup(createElement(VdaSection, commonProps));
    const capitalGainsStep = renderToStaticMarkup(
      createElement(CapitalGainsSection, {
        ...commonProps,
        onPendingChange: () => {},
        onReviewStatusChange: () => {},
      }),
    );

    for (const markup of [cryptoStep, capitalGainsStep]) {
      expect(markup).toContain(
        'Gain/loss totals from the flagged statement were not imported, and existing gain and loss',
      );
      expect(markup).toContain('values were left unchanged.');
      expect(markup).toContain(
        'Gross proceeds were unknown in a flagged row, so existing sale consideration was left unchanged.',
      );
      expect(markup).toContain('this reminder does not block calculation.');
      expect(markup).toContain('I reviewed or corrected the crypto figures');
      expect(markup).toContain('type="button"');
    }
  });

  it('preserves complete VDA gains and losses if any imported row needs manual correction', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Coin,Gross Proceeds,Cost of Acquisition,Realized P&L',
        'BTC,150000,100000,50000',
        'ETH,50000,,50000',
      ].join('\n'),
    );
    const existing = {
      ...initialFormState,
      vda: { ...initialFormState.vda, gains: 125000, losses: 30000, saleConsideration: 90000 },
    };

    expect(summary.vda).toMatchObject({ gains: 0, losses: 0, saleConsideration: 200000 });
    expect(summary.warnings).toContain(
      'No VDA gain/loss totals were imported from this statement because at least one crypto row ' +
        'needs manual correction. Existing entered totals are left unchanged; correct the full ' +
        'totals manually before filing.',
    );
    const cleanReplacement = {
      ...summary,
      trades: summary.trades.map((trade) => ({
        ...trade,
        gainNeedsManualReview: false,
        grossProceedsReported: true,
        acquisitionCostReported: true,
      })),
    };
    const noReviewNeeded = { gainLossTotals: false, saleConsideration: false };
    expect(updateVdaReviewStatus(noReviewNeeded, summary)).toEqual({
      gainLossTotals: true,
      saleConsideration: false,
    });
    const unresolvedReview = { gainLossTotals: true, saleConsideration: true };
    expect(updateVdaReviewStatus(unresolvedReview, cleanReplacement)).toEqual(unresolvedReview);
    expect(updateVdaReviewStatus(noReviewNeeded, cleanReplacement)).toEqual(noReviewNeeded);
    const unknownProceeds = {
      ...cleanReplacement,
      trades: cleanReplacement.trades.map((trade) =>
        trade.assetClass === 'vda' ? { ...trade, grossProceedsReported: false } : trade,
      ),
    };
    expect(updateVdaReviewStatus(noReviewNeeded, unknownProceeds)).toEqual({
      gainLossTotals: true,
      saleConsideration: true,
    });
    expect(applyCapitalGainsImport(existing, summary).vda).toMatchObject({
      gains: 125000,
      losses: 30000,
      saleConsideration: 200000,
    });
  });

  it('requires an issuer when employer-share vesting or gains are entered', () => {
    expect(hasUnclassifiedEsopShares(initialFormState.esopRsu)).toBe(false);
    expect(
      hasUnclassifiedEsopShares({
        ...initialFormState.esopRsu,
        shortTermGain: 1,
      }),
    ).toBe(true);
    expect(
      hasUnclassifiedEsopShares({
        ...initialFormState.esopRsu,
        perquisiteValue: 1,
      }),
    ).toBe(true);
    expect(
      hasUnclassifiedEsopShares({
        ...initialFormState.esopRsu,
        gainSource: 'foreign',
        longTermGain: 1,
      }),
    ).toBe(false);
    expect(
      hasUnclassifiedEsopShares({
        ...initialFormState.esopRsu,
        gainSource: 'indianListed',
        perquisiteValue: 1,
      }),
    ).toBe(false);
  });

  it.each([
    { peakValue: 100000, closingValue: 0 },
    { peakValue: 0, closingValue: 100000 },
  ])('retains valuation-only foreign assets: %o', (values) => {
    const asset = { country: '', kind: 'equity' as const, description: '', ...values };
    const input = toTaxCalculationInput({ ...initialFormState, foreignAssets: [asset] });
    expect(input.foreignAssets).toEqual([asset]);
    expect(
      recommendItrForm(buildItrRecommenderInput(input, calculateTaxForRegime(input, 'new')))
        .recommendedForm,
    ).toBe('ITR-2');
  });

  it('drops only blank foreign asset rows', () => {
    const input = toTaxCalculationInput({
      ...initialFormState,
      foreignAssets: [
        { country: ' ', kind: 'equity', description: ' ', peakValue: 0, closingValue: 0 },
        { country: '', kind: 'bank', description: '' },
        { country: 'US', kind: 'bank', description: '' },
        { country: '', kind: 'other', description: 'Holding' },
      ],
    });
    expect(input.foreignAssets).toEqual([
      { country: 'US', kind: 'bank', description: '' },
      { country: '', kind: 'other', description: 'Holding' },
    ]);
  });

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

  it('preserves a Form 16 salary breakdown when importing Form 26AS and reconciles differences', () => {
    const form16: Form16Summary = {
      salary: 1750000,
      perquisites: 50000,
      profitsInLieu: 0,
      grossSalary: 1800000,
      hraExemption: 0,
      deductions: { section80C: 0, section80CCD1B: 0, section80D: 0, section80E: 0, section80G: 0 },
      taxDeducted: 0,
      warnings: [],
    };
    const form26as: Form26ASSummary = {
      salaryIncome: 1800000,
      interestIncome: 3000,
      dividendIncome: 0,
      otherIncome: 0,
      advanceAndSelfAssessmentTax: 0,
      totalTaxPaid: 150000,
      vdaSaleConsideration: 0,
      vdaTaxDeducted: 0,
      sections: [],
    };
    const existing = applyForm16(initialFormState, form16);
    const imported = applyForm26ASSummary(existing, form26as);
    expect(imported.salary).toEqual(existing.salary);
    expect(imported.otherIncome.otherInterest).toBe(3000);
    expect(imported.taxAlreadyPaid).toBe(150000);
    expect(reconcile(toTaxCalculationInput(imported), { form26as }).filter(
      (issue) => issue.field === 'salary',
    )).toEqual([]);
    expect(reconcile(toTaxCalculationInput(imported), {
      form26as: { ...form26as, salaryIncome: 1900000 },
    })).toContainEqual(expect.objectContaining({
      field: 'salary', source: 'Form 26AS', entered: 1800000, reported: 1900000,
    }));
    expect(applyForm26ASSummary(initialFormState, form26as).salary.specialAllowance).toBe(1800000);
  });

  it('preserves salary when any salary component or ESOP perquisite is already entered', () => {
    const form26as: Form26ASSummary = {
      salaryIncome: 1800000,
      interestIncome: 0,
      dividendIncome: 0,
      otherIncome: 0,
      advanceAndSelfAssessmentTax: 0,
      totalTaxPaid: 0,
      vdaSaleConsideration: 0,
      vdaTaxDeducted: 0,
      sections: [],
    };
    for (const field of ['basic', 'hraReceived', 'lta', 'specialAllowance', 'perquisites', 'profitsInLieu'] as const) {
      const existing = { ...initialFormState, salary: { ...initialFormState.salary, [field]: 50000 } };
      expect(applyForm26ASSummary(existing, form26as).salary).toEqual(existing.salary);
    }
    const existing = {
      ...initialFormState,
      esopRsu: { ...initialFormState.esopRsu, perquisiteValue: 50000 },
    };
    expect(applyForm26ASSummary(existing, form26as).salary).toEqual(existing.salary);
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
    expect(filledForm16.assessmentYear).toBe(initialFormState.assessmentYear);
    expect(form16YearMismatchWarning(form16.financialYear, initialFormState.assessmentYear)).toBe(
      'This Form 16 is for FY2025-26, but the selected financial year is FY2026-27. The selected year was left unchanged.',
    );
    expect(form16YearMismatchWarning(form16.financialYear, 'FY2025-26')).toBeUndefined();
    expect(
      form16YearMismatchWarning(
        'FY2020-21',
        initialFormState.assessmentYear,
      ),
    ).toContain('which is not supported');
    const markup = renderToStaticMarkup(
      createElement(Form16Upload, {
        assessmentYear: initialFormState.assessmentYear,
        summary: form16,
        historicalFinancialYears: ['FY2025-26'],
        onChange: () => {},
        onImport: () => {},
        onPendingChange: () => {},
      }),
    );
    expect(markup).toContain(
      'This Form 16 is for FY2025-26, but the selected financial year is FY2026-27. The selected year was left unchanged.',
    );
    const replacedMarkup = renderToStaticMarkup(
      createElement(Form16Upload, {
        assessmentYear: 'FY2025-26',
        summary: form16,
        historicalFinancialYears: ['FY2024-25'],
        onChange: () => {},
        onImport: () => {},
        onPendingChange: () => {},
      }),
    );
    expect(replacedMarkup).toContain(
      'This Form 16 is for FY2024-25, but the selected financial year is FY2025-26. The selected year was left unchanged.',
    );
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
