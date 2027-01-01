import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import {
  AisParseError,
  Form16ParseError,
  calculateAdvanceTax,
  calculateMarginalRates,
  compareRegimes,
  estimatePensionSaving,
  generateAdvanceTaxCalendar,
  listCapitalGainsFormats,
  parseAis,
  parseCapitalGainsStatement,
  parseForm16Text,
  parseForm26AS,
  planContributions,
  reconcile,
  registerCapitalGainsFormat,
  runPreFilingChecks,
  toCapitalGainsInput,
} from '../src';
import type { TaxCalculationInput } from '../src';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

const FORM_26AS = [
  '1^ACME TECHNOLOGIES PVT LTD^192^30-Jun-2025^1800000.00^160000.00^160000.00',
  '2^EXAMPLE BANK LTD^194A^31-Dec-2025^60000.00^6000.00^6000.00',
  '3^COINX INDIA PVT LTD^194S^31-Jan-2026^500000.00^5000.00^5000.00',
].join('\n');

/** A return matching Form 16 and Form 26AS; the AIS includes a possible duplicate. */
const matching: TaxCalculationInput = {
  assessmentYear: 'FY2025-26',
  ageCategory: 'below60',
  salary: {
    basic: 0,
    hraReceived: 0,
    rentPaid: 0,
    cityType: 'metro',
    lta: 0,
    specialAllowance: 1800000,
  },
  otherIncome: { savingsInterest: 12500, otherInterest: 60000, dividendIncome: 15000 },
  capitalGains: { equitySTCG: 40000 },
  vda: { gains: 100000, saleConsideration: 500000, tdsDeducted: 5000 },
  taxAlreadyPaid: 171000,
};

describe('parseAis', () => {
  it.each(['TDS Transaction Date', 'TDS Date Of Deposit', 'TCS Transaction Date'])(
    'excludes qualified date metadata %s without dropping cumulative amounts',
    (dateHeader) => {
      const summary = parseAis(
        `Description,Amount,TDS Deducted To Date,${dateHeader}\nSalary,1000000,100000,20250101`,
      );
      expect(summary.taxDeducted).toBe(100000);
      expect(parseAis(
        `Description,Amount,${dateHeader}\nSalary,1000000,20250101`,
      ).taxDeducted).toBe(0);
    },
  );

  it('ignores CSV TDS and TCS metadata regardless of column order', () => {
    const summary = parseAis([
      'Description,Amount,TDS Rate,TDS Deducted,TDS Section,TDS Date,TCS Collected,TCS Rate,TCS Section,TCS Date',
      'Salary,1000000,10,100000,192,20250101,500,5,206,20250201',
      'Dividend,20000,10,,194,20250101,,5,206,20250201',
    ].join('\n'));
    expect(summary.records.map((record) => record.taxDeducted)).toEqual([100500, 0]);
    expect(summary.taxDeducted).toBe(100500);
  });

  it('keeps the header delimiter for rows with unquoted digit-grouping commas', () => {
    const summary = parseAis(
      [
        'Description;Amount;TDS Deducted',
        'Salary;1,800,000;160,000',
        'Description,Amount,TDS Deducted',
        'Dividend,5000,500',
      ].join('\n'),
    );

    expect(summary.totals.salary).toBe(1800000);
    expect(summary.totals.dividend).toBe(5000);
    expect(summary.taxDeducted).toBe(160500);
  });

  it('reads semicolon rows containing quoted commas and escaped quotes', () => {
    const summary = parseAis([
      'Description;Information Source;Amount Reported;TDS Deducted',
      'Salary;"Example, ""Ltd""";"10,00,000";"1,00,000"',
      'Dividend;Bank;5000;500',
    ].join('\n'));
    expect(summary.records).toHaveLength(2);
    expect(summary.records[0].source).toBe('Example, "Ltd"');
    expect(summary.totals.salary).toBe(1000000);
    expect(summary.totals.dividend).toBe(5000);
    expect(summary.taxDeducted).toBe(100500);
  });

  it('retains TCS from ignored remittance rows without adding the transaction to income', () => {
    const summary = parseAis(
      [
        'Information Description,Information Source,Amount Reported,TCS Collected',
        'Remittance to foreign vendor,FOREIGN BANK,500000,25000',
      ].join('\n'),
    );
    expect(summary.records).toHaveLength(0);
    expect(summary.totals.other).toBe(0);
    expect(summary.taxDeducted).toBe(25000);
    expect(summary.warnings[0]).toContain('not income');
  });

  it('classifies income described as paid by an employer or bank, but excludes taxpayer-paid items', () => {
    const summary = parseAis(
      [
        'Information Description,Information Source,Amount Reported,TDS Deducted',
        'Salary paid by employer,ACME LTD,1000000,100000',
        'Interest paid by bank,EXAMPLE BANK,25000,2500',
        'Rent paid by taxpayer,LANDLORD,120000,1200',
      ].join('\n'),
    );

    expect(summary.records).toHaveLength(2);
    expect(summary.totals).toMatchObject({ salary: 1000000, otherInterest: 25000 });
    expect(summary.taxDeducted).toBe(103700);
    expect(summary.warnings[0]).toContain('1 row');
    const mismatches = reconcile(
      { assessmentYear: 'FY2025-26', ageCategory: 'below60' },
      { ais: summary },
    );
    expect(mismatches).toEqual(expect.arrayContaining([
      expect.objectContaining({ source: 'AIS', field: 'salary', reported: 1000000, severity: 'warning' }),
      expect.objectContaining({ source: 'AIS', field: 'interest', reported: 25000, severity: 'warning' }),
    ]));
  });

  it('retains credits on distinct ignored rows with the same source and amount', () => {
    const summary = parseAis(
      [
        'Information Description,Information Source,Amount Reported,TCS Collected',
        'Remittance to foreign vendor,FOREIGN BANK,500000,25000',
        'Foreign remittance,FOREIGN BANK,500000,25000',
      ].join('\n'),
    );
    expect(summary.records).toHaveLength(0);
    expect(summary.totals.other).toBe(0);
    expect(summary.taxDeducted).toBe(50000);
  });

  it('adds TDS and TCS independently and keeps distinct descriptions with matching amounts', () => {
    const summary = parseAis(
      [
        'Information Description,Information Source,Amount Reported,TDS Deducted,TCS Collected',
        'Interest other than interest on securities,EXAMPLE BANK,60000,6000,0',
        'Interest from deposit,EXAMPLE BANK,60000,0,125',
      ].join('\n'),
    );
    expect(summary.records).toHaveLength(2);
    expect(summary.totals.otherInterest).toBe(120000);
    expect(summary.taxDeducted).toBe(6125);
    expect(summary.warnings).toHaveLength(1);
    expect(summary.warnings[0]).toContain('descriptions may differ');
  });

  it('keeps identical-looking AIS rows and warns that they may be duplicates', () => {
    const summary = parseAis(
      [
        'Information Description,Information Source,Amount Reported,TDS Deducted',
        'Interest from deposit,EXAMPLE BANK,60000,6000',
        'Interest from deposit,EXAMPLE BANK,60000,6000',
      ].join('\n'),
    );
    expect(summary.records).toHaveLength(2);
    expect(summary.totals.otherInterest).toBe(120000);
    expect(summary.taxDeducted).toBe(12000);
    expect(summary.warnings[0]).toContain('1 row matched another row');
    expect(summary.warnings[0]).toContain('All rows were kept');
  });

  it('reads the sample CSV into category totals', () => {
    const summary = parseAis(fixture('ais-sample.csv'));
    expect(summary.totals).toMatchObject({
      salary: 1800000,
      savingsInterest: 12500,
      // Similar TDS and SFT descriptions are retained because equal source/value is not proof of duplication.
      otherInterest: 120000,
      // The value accepted by the taxpayer wins over the reported one.
      dividend: 15000,
      vda: 500000,
      securitiesSale: 240000,
    });
    expect(summary.financialYear).toBe('FY2025-26');
    expect(summary.taxDeducted).toBe(171000);
    expect(summary.vdaTaxDeducted).toBe(5000);
    expect(summary.warnings).toHaveLength(2);
    expect(summary.warnings[1]).toContain('descriptions may differ');
  });

  it('keeps VDA TDS separate from TCS in CSV summaries', () => {
    const summary = parseAis(
      'Description,Amount,TDS Deducted,TCS Collected\nCrypto sale,500000,5000,700',
    );

    expect(summary.records[0]).toMatchObject({ taxDeducted: 5700, tdsDeducted: 5000 });
    expect(summary.taxDeducted).toBe(5700);
    expect(summary.vdaTaxDeducted).toBe(5000);
  });

  it('retains the financial year from JSON metadata and converts assessment year metadata', () => {
    expect(
      parseAis(
        JSON.stringify({
          financialYear: '2025-26',
          records: [{ description: 'Salary', amount: 1000000 }],
        }),
      ).financialYear,
    ).toBe('FY2025-26');
    expect(
      parseAis(
        JSON.stringify({
          financialYear: 'FY2025-26',
          records: [{ description: 'Salary', amount: 1000000 }],
        }),
      ).financialYear,
    ).toBe('FY2025-26');
    expect(
      parseAis(
        JSON.stringify({
          assessmentYear: '2026-27',
          records: [{ description: 'Salary', amount: 1000000 }],
        }),
      ).financialYear,
    ).toBe('FY2025-26');
  });

  it('uses explicit CSV year columns and warns rather than choosing among conflicting years', () => {
    const sameYear = parseAis(
      'Description,Financial Year,Amount\nSalary,2025-26,1000000\nDividend,2025-26,5000',
    );
    expect(sameYear.financialYear).toBe('FY2025-26');

    const conflicting = parseAis(
      'Description,Financial Year,Amount\nSalary,2025-26,1000000\nDividend,2024-25,5000',
    );
    expect(conflicting.financialYear).toBeUndefined();
    expect(conflicting.warnings).toContain(
      'The AIS contains conflicting financial years (FY2024-25, FY2025-26); no year was selected. Check the statement before relying on year-specific totals.',
    );
  });

  it('does not infer a statement year from ordinary descriptions or amount cells', () => {
    const summary = parseAis('Description,Amount\nSalary,1000000\nDividend,2025-26');
    expect(summary.financialYear).toBeUndefined();
  });

  it('keeps nested VDA TDS separate from TCS in JSON summaries', () => {
    const summary = parseAis(
      JSON.stringify({
        tis: [
          {
            informationCategory: 'Crypto',
            processedValue: 500000,
            details: [{ tdsDeducted: 5000, tcsCollected: 700 }],
          },
        ],
      }),
    );

    expect(summary.records[0]).toMatchObject({ taxDeducted: 5700, tdsDeducted: 5000 });
    expect(summary.taxDeducted).toBe(5700);
    expect(summary.vdaTaxDeducted).toBe(5000);
  });

  it('reads decrypted JSON without counting nested details twice', () => {
    const summary = parseAis(
      JSON.stringify({
        tis: [
          {
            informationCategory: 'Dividend',
            processedValue: 8000,
            details: [{ informationCategory: 'Dividend', reportedValue: 8000 }],
          },
          { informationCategory: 'Salary', processedValue: '9,00,000', tdsDeducted: '45,000' },
        ],
      }),
    );
    expect(summary.totals.dividend).toBe(8000);
    expect(summary.totals.salary).toBe(900000);
    expect(summary.taxDeducted).toBe(45000);
  });

  it('uses nested TDS/TCS when summary totals are absent without double-counting populated levels', () => {
    const summary = parseAis(
      JSON.stringify({
        tis: [
          {
            informationCategory: 'Dividend',
            processedValue: 8000,
            details: [
              {
                informationCategory: 'Dividend',
                reportedValue: 8000,
                tdsDeducted: 100,
                details: [{ tdsDeducted: 900, tcsCollected: 20 }],
              },
              {
                informationCategory: 'Dividend',
                reportedValue: 2000,
                tdsDeducted: 50,
                tcsCollected: 0,
              },
            ],
          },
          {
            informationCategory: 'Interest from deposit',
            processedValue: 1000,
            tdsDeducted: 10,
            details: [
              {
                informationCategory: 'Interest from deposit',
                reportedValue: 1000,
                tdsDeducted: 99,
                tcsCollected: 5,
              },
            ],
          },
        ],
      }),
    );

    expect(summary.records).toHaveLength(2);
    expect(summary.totals).toMatchObject({ dividend: 8000, otherInterest: 1000 });
    expect(summary.taxDeducted).toBe(185);
  });

  it('ignores nested TDS/TCS rates as amounts while retaining nested tax values', () => {
    const summary = parseAis(
      JSON.stringify({
        tis: [
          {
            informationCategory: 'Dividend',
            processedValue: 8000,
            details: [{ tdsRate: 10, tcsRate: 5 }],
          },
          {
            informationCategory: 'Interest from deposit',
            processedValue: 1000,
            details: [
              {
                tdsDeducted: 1000,
                tdsRate: 10,
                tdsSection: 192,
                tcsCollected: 200,
                tcsRate: 2,
              },
            ],
          },
          {
            informationCategory: 'Salary',
            processedValue: 50000,
            details: [
              { tdsDeductedForPeriod: 100 },
              { tdsDeductedUnderSection: 200 },
              { tdsDeductedToDate: 300 },
              { tdsDeductedTillDate: 400 },
              { tdsDeductedDate: 20250101 },
            ],
          },
        ],
      }),
    );

    expect(summary.records).toHaveLength(3);
    expect(summary.totals).toMatchObject({
      dividend: 8000,
      otherInterest: 1000,
      salary: 50000,
    });
    expect(summary.taxDeducted).toBe(2200);
  });

  it('rejects encrypted or unrelated files', () => {
    expect(() => parseAis('{"not json')).toThrow(AisParseError);
    expect(() => parseAis('q83hf92hf==')).toThrow(AisParseError);
  });
});

describe('parseForm16Text', () => {
  it.each([
    '(as per Form No. 12BA, wherever applicable)',
    '(as per Form No.\n12BA, wherever applicable)',
    '(as per Form No. 12BA, reference ABC123Z)',
  ])('skips identifiers in wrapped labels: %s', (reference) => {
    const summary = parseForm16Text(
      `Salary as per provisions contained in section 17(1) 10,00,000.00
Value of perquisites under section 17(2)
${reference}
50,000.00
(c) Profits in lieu of salary under section 17(3)
${reference}
25,000.50`,
    );
    expect(summary).toMatchObject({
      salary: 1000000,
      perquisites: 50000,
      profitsInLieu: 25000.5,
      grossSalary: 1075000.5,
    });
  });

  it('reads salary, deductions and TDS from the sample', () => {
    const summary = parseForm16Text(fixture('form16-sample.txt'));
    expect(summary).toMatchObject({
      financialYear: 'FY2025-26',
      salary: 1750000,
      perquisites: 50000,
      profitsInLieu: 0,
      grossSalary: 1800000,
      hraExemption: 120000,
      taxDeducted: 160000,
      deductions: {
        section80C: 150000,
        section80CCD1B: 50000,
        section80D: 22000,
        section80E: 0,
        section80G: 5000,
      },
    });
  });

  it('rejects text without Part B', () => {
    expect(() => parseForm16Text('Some other PDF 12345')).toThrow(Form16ParseError);
  });

  it('warns that aggregate 80D premiums need manual splitting', () => {
    const summary = parseForm16Text(fixture('form16-sample.txt'));
    expect(summary.deductions.section80D).toBe(22000);
    expect(summary.warnings).toEqual(
      expect.arrayContaining([expect.stringContaining('aggregate Section 80D')]),
    );
  });
});

describe('reconcile', () => {
  const sources = {
    form26as: parseForm26AS(FORM_26AS),
    ais: parseAis(fixture('ais-sample.csv')),
    form16: parseForm16Text(fixture('form16-sample.txt')),
  };

  it('includes Section 17(2) and 17(3) once and does not double-count ESOP perquisites', () => {
    const input: TaxCalculationInput = {
      ...matching,
      salary: {
        ...matching.salary!,
        specialAllowance: 1650000,
        perquisites: 50000,
        profitsInLieu: 50000,
      },
      esopRsu: { perquisiteValue: 50000 },
    };
    const mismatches = reconcile(input, sources);
    expect(mismatches.some((entry) => entry.field === 'salary')).toBe(false);
  });

  it('reports the possible duplicate AIS interest rather than silently discarding it', () => {
    const mismatches = reconcile(matching, sources);
    expect(mismatches.filter((entry) => entry.severity === 'warning')).toEqual([
      expect.objectContaining({
        field: 'interest',
        source: 'AIS',
        entered: 72500,
        reported: 132500,
      }),
    ]);
    // Savings interest carries no TDS, so Form 26AS shows less interest than was entered.
    expect(mismatches).toHaveLength(2);
    expect(mismatches[0]).toMatchObject({ field: 'interest', source: 'Form 26AS' });
  });

  it('compares 194S TDS separately even when total tax paid matches', () => {
    const mismatches = reconcile(
      { ...matching, vda: { ...matching.vda!, tdsDeducted: 1000 } },
      sources,
    );

    expect(mismatches).toContainEqual(
      expect.objectContaining({
        field: 'vdaTds',
        source: 'Form 26AS',
        entered: 1000,
        reported: 5000,
      }),
    );
    expect(mismatches.some((entry) => entry.field === 'taxPaid')).toBe(false);
  });

  it('compares AIS VDA TDS with the entered VDA TDS', () => {
    const ais = parseAis(
      'Description,Amount,TDS Deducted,TCS Collected\nCrypto sale,500000,5000,700',
    );
    const input = { ...matching, vda: { ...matching.vda!, tdsDeducted: 1000 } };

    expect(reconcile(input, { ais })).toContainEqual(
      expect.objectContaining({
        field: 'vdaTds',
        source: 'AIS',
        entered: 1000,
        reported: 5000,
      }),
    );
    expect(
      reconcile({ ...input, vda: { ...input.vda!, tdsDeducted: 5000 } }, { ais }).some(
        (entry) => entry.field === 'vdaTds',
      ),
    ).toBe(false);
  });

  it.each([
    ['Indian listed employer shares', { esopRsu: { gainSource: 'indianListed' as const, longTermGain: 200000 } }],
    ['Indian unlisted employer shares', { esopRsu: { gainSource: 'indianUnlisted' as const, longTermGain: 200000 } }],
    ['intraday trading', { businessIncome: { intradayProfitOrLoss: -1000 } }],
  ])('accepts %s as a declaration for AIS securities sales', (_activity, activity) => {
    const ais = parseAis('Description,Amount\nSale of equity shares,500000');
    const input = { ...matching, capitalGains: undefined, ...activity };

    expect(reconcile(input, { ais }).filter((entry) => entry.field === 'capitalGains')).toEqual([]);
  });

  it('does not count explicit foreign employer-share gains as an AIS securities declaration', () => {
    const ais = parseAis('Description,Amount\nSale of equity shares,500000');
    const input = {
      ...matching,
      capitalGains: undefined,
      esopRsu: { gainSource: 'foreign' as const, longTermGain: 200000 },
    };

    expect(reconcile(input, { ais })).toContainEqual(
      expect.objectContaining({
        field: 'capitalGains',
        source: 'AIS',
        severity: 'warning',
        message: expect.stringContaining('no capital gain or loss is entered'),
      }),
    );
  });

  it.each([
    ['unclassified employer-share gains', { esopRsu: { longTermGain: 200000 } }],
    ['generic trading activity', { businessIncome: { hasTradingActivity: true } }],
  ])('asks for confirmation for %s instead of reporting it missing', (_activity, activity) => {
    const ais = parseAis('Description,Amount\nSale of equity shares,500000');
    const input = { ...matching, capitalGains: undefined, ...activity };

    expect(reconcile(input, { ais })).toContainEqual(
      expect.objectContaining({
        field: 'capitalGains',
        source: 'AIS',
        severity: 'info',
        message: expect.stringContaining('Confirm'),
      }),
    );
  });

  it('flags every seeded mismatch', () => {
    const seeded: TaxCalculationInput = {
      ...matching,
      salary: { ...matching.salary!, specialAllowance: 1500000 },
      otherIncome: { savingsInterest: 12500, otherInterest: 0, dividendIncome: 0 },
      capitalGains: undefined,
      // Derivatives are not securities sales, so they must not silence the capital gains warning.
      businessIncome: { fnoProfitOrLoss: -45000 },
      vda: undefined,
      taxAlreadyPaid: 250000,
    };
    const flagged = reconcile(seeded, sources)
      .filter((entry) => entry.severity === 'warning')
      .map((entry) => `${entry.source}:${entry.field}`);
    expect(flagged.sort()).toEqual(
      [
        'Form 26AS:salary',
        'AIS:salary',
        'Form 16:salary',
        'Form 26AS:interest',
        'AIS:interest',
        'AIS:dividend',
        'Form 26AS:vdaConsideration',
        'Form 26AS:vdaTds',
        'AIS:vdaTds',
        'AIS:vdaConsideration',
        'AIS:capitalGains',
        'Form 26AS:taxPaid',
      ].sort(),
    );
  });
});

describe('runPreFilingChecks', () => {
  const ids = (input: TaxCalculationInput) =>
    runPreFilingChecks(input, compareRegimes(input)).map((issue) => issue.id);
  const regimeChoice = (input: TaxCalculationInput) =>
    runPreFilingChecks(input, {
      ...compareRegimes(input),
      recommendedRegime: 'old',
      savings: 100,
    }).find((issue) => issue.id === 'regime-choice')?.message;

  it('raises limits, crypto TDS and missing Schedule FA', () => {
    const found = ids({
      ...matching,
      deductions: { section80C: 200000 },
      vda: { gains: 1, losses: 500, saleConsideration: 500000, tdsDeducted: 1000 },
      businessIncome: { presumptive: { scheme: '44ADA', digitalReceipts: 9000000 } },
      foreignIncome: [{ country: 'US', head: 'dividend', amount: 1000, taxPaid: 250 }],
    });
    expect(found).toEqual(
      expect.arrayContaining([
        '80c-cap',
        'vda-tds',
        'vda-loss',
        'presumptive-limit',
        'form-67',
        'schedule-fa',
      ]),
    );
  });

  it('has no warnings for a consistent return', () => {
    expect(
      runPreFilingChecks(matching, compareRegimes(matching)).filter(
        (issue) => issue.severity === 'warning',
      ),
    ).toEqual([]);
  });

  it('uses declared business activity when recommending Form 10-IEA for the old regime', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: { hasTradingActivity: true },
    };

    expect(regimeChoice(input)).toContain('Form 10-IEA');
    expect(regimeChoice(input)).toContain('re-enter the new regime only once');
  });

  it('uses declared business income from the recommender input for Form 10-IEA advice', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      otherIncomeSources: { hasBusinessOrProfessionIncome: true },
    };

    expect(regimeChoice(input)).toContain('Form 10-IEA');
  });

  it('does not apply new-regime-default or Form 10-IEA guidance before FY2023-24', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2022-23',
      ageCategory: 'below60',
      businessIncome: { hasTradingActivity: true },
    };
    const message = regimeChoice(input);

    expect(message).not.toContain('new regime');
    expect(message).not.toContain('Form 10-IEA');
  });

  it('detects business activity even when presumptive income is offset by a business loss', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      businessIncome: {
        presumptive: { scheme: '44AD', digitalReceipts: 100000 },
        regularProfitOrLoss: -6000,
      },
    };

    expect(regimeChoice(input)).toContain('Form 10-IEA');
  });

  it('does not recommend Form 10-IEA for an old-regime choice without business activity', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
    };

    expect(regimeChoice(input)).toContain('select the old regime in the return');
    expect(regimeChoice(input)).not.toContain('Form 10-IEA');
  });

  it('does not request Schedule FA for Indian unlisted employer shares', () => {
    const found = ids({
      ...matching,
      esopRsu: { gainSource: 'indianUnlisted', longTermGain: 200000 },
    });
    expect(found).not.toContain('schedule-fa');
  });

  it('does not treat Indian listed employer-share vesting or gains as foreign or unlisted', () => {
    const found = ids({
      ...matching,
      esopRsu: {
        gainSource: 'indianListed',
        perquisiteValue: 100000,
        longTermGain: 200000,
      },
    });
    expect(found).not.toContain('schedule-fa');
    expect(found).not.toContain('esop-unlisted-holding');
    expect(found).not.toContain('esop-gain-source');
  });

  it('requests Schedule FA for foreign employer shares when the resident has no listed assets', () => {
    const found = ids({
      ...matching,
      esopRsu: { gainSource: 'foreign', longTermGain: 200000 },
    });
    expect(found).toContain('schedule-fa');
  });

  it('retains the Schedule FA warning for unclassified resident employer-share gains', () => {
    const found = ids({
      ...matching,
      esopRsu: { shortTermGain: 100000 },
    });
    expect(found).toContain('schedule-fa');
    expect(found).toContain('esop-gain-source');
  });

  it('asks residents with foreign vesting value to verify the Schedule FA reporting period', () => {
    const input: TaxCalculationInput = {
      ...matching,
      esopRsu: { perquisiteValue: 100000, gainSource: 'foreign' },
    };
    const issues = runPreFilingChecks(input, compareRegimes(input));
    expect(issues).toContainEqual(
      expect.objectContaining({ id: 'schedule-fa', message: expect.stringContaining('Verify') }),
    );
  });

  it('does not request Schedule FA for Indian vesting or non-resident foreign vesting', () => {
    const indian = ids({
      ...matching,
      esopRsu: { gainSource: 'indianUnlisted', perquisiteValue: 100000 },
    });
    expect(indian).not.toContain('schedule-fa');
    expect(indian).toContain('esop-unlisted-holding');
    expect(ids({
      ...matching,
      residency: 'nonResident',
      esopRsu: { gainSource: 'foreign', perquisiteValue: 100000 },
    })).not.toContain('schedule-fa');
  });

  it('warns to select a source when employer-share gains are unclassified', () => {
    const input: TaxCalculationInput = {
      ...matching,
      residency: 'nonResident',
      esopRsu: { longTermGain: 200000 },
    };
    const issues = runPreFilingChecks(input, compareRegimes(input));
    expect(issues).toContainEqual(
      expect.objectContaining({
        id: 'esop-gain-source',
        severity: 'warning',
        message: expect.stringContaining('select foreign shares'),
      }),
    );
  });
});

describe('broker format registry', () => {
  it('reads an F&O and intraday statement as business income', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Contract,Expiry,Segment,Buy Value,Sell Value,Realized P&L',
        'NIFTY25JUNFUT,26-Jun-2025,Futures,500000,520000,20000',
        'BANKNIFTY CE,26-Jun-2025,Options,30000,10000,-20500',
        'INFY,,Intraday,100000,101000,1000',
      ].join('\n'),
    );
    expect(summary.format).toBe('india-fno');
    expect(summary.trading).toEqual({ fno: -500, intraday: 1000 });
    expect(summary.india.equitySTCG).toBe(0);
    expect(summary.warnings).toEqual([]);
  });

  it('keeps crypto gains and losses apart and totals the TDS', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Coin,Buy Date,Sell Date,Cost of Acquisition,Sale Consideration,TDS (1%)',
        'BTC,01-04-2025,01-06-2025,100000,150000,1500',
        'ETH,01-04-2025,01-06-2025,80000,50000,500',
      ].join('\n'),
    );
    expect(summary.format).toBe('india-crypto');
    expect(summary.vda).toEqual({
      gains: 50000,
      losses: 30000,
      saleConsideration: 200000,
      tdsDeducted: 2000,
    });
  });

  it('reads a mutual fund registrar statement', () => {
    const summary = parseCapitalGainsStatement(
      [
        'Scheme Name,Folio No,Purchase Date,Redemption Date,Purchase Amount,Redemption Amount',
        'Example Flexi Cap Fund,123/4,01-04-2023,01-06-2025,100000,150000',
        'Example Gilt Fund,123/5,01-04-2025,01-06-2025,100000,101000',
      ].join('\n'),
    );
    expect(summary.format).toBe('india-mutual-fund');
    expect(summary.india).toMatchObject({ equityLTCG: 50000, otherSTCG: 1000 });
  });

  it('treats same-day delivery trades as intraday', () => {
    const summary = parseCapitalGainsStatement(
      'Symbol,Buy Date,Sell Date,Buy Value,Sell Value\nINFY,02-06-2025,02-06-2025,100,150',
    );
    expect(summary.trading.intraday).toBe(50);
  });

  it('accepts new formats and refuses duplicates', () => {
    const definition = {
      id: 'test-broker',
      label: 'Test broker',
      currency: 'INR' as const,
      dayFirst: true,
      detect: (headers: string[]) => headers.includes('papier'),
      columns: [
        ['security', /^papier$/],
        ['gain', /^gewinn$/],
      ] as Array<['security' | 'gain', RegExp]>,
    };
    registerCapitalGainsFormat(definition);
    expect(listCapitalGainsFormats().map((format) => format.id)).toContain('test-broker');
    expect(parseCapitalGainsStatement('Papier,Gewinn\nABC,250').india.equitySTCG).toBe(250);
    expect(() => registerCapitalGainsFormat(definition)).toThrow('already registered');
  });

  it('moves net losses into the loss fields', () => {
    expect(
      toCapitalGainsInput({ equitySTCG: -300, equityLTCG: 500, otherSTCG: 50, otherLTCG: -70 }),
    ).toEqual({
      equitySTCG: 0,
      equityLTCG: 500,
      otherSTCG: 50,
      otherLTCG: 0,
      shortTermLoss: 300,
      longTermLoss: 70,
    });
  });
});

describe('planning tools', () => {
  it('shows the marginal rate of the next slab', () => {
    const rates = calculateMarginalRates(matching, 100000, 2);
    // Taxable income of about 18 lakh sits in the 20% new-regime slab: 20% plus 4% cess.
    expect(rates[0].newRegimeRate).toBeCloseTo(20.8, 1);
    expect(rates[0].oldRegimeRate).toBeCloseTo(31.2, 1);
  });

  it('does not promise a saving while the new regime stays cheaper', () => {
    const plan = planContributions(matching);
    const nps = plan.options.find((option) => option.id === 'section80CCD1B');
    expect(nps?.remaining).toBe(50000);
    expect(nps?.oldRegimeSaving).toBeCloseTo(15600, -1);
    expect(plan.regimeAfter).toBe('new');
    expect(plan.netSaving).toBe(0);
  });

  it('estimates the saving of extra pension contributions abroad', () => {
    expect(
      estimatePensionSaving({ country: 'uk', annualIncome: 40000 }, 1000),
    ).toBeCloseTo(200, 0);
    expect(estimatePensionSaving({ country: 'singapore', annualIncome: 40000 }, 1000)).toBeUndefined();
  });

  it('creates calendar reminders for each instalment', () => {
    const now = new Date('2025-05-01T10:00:00Z');
    const calendar = generateAdvanceTaxCalendar(calculateAdvanceTax(100000, 0, 'FY2025-26'), now);
    expect(calendar?.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(calendar).toContain('DTSTART;VALUE=DATE:20250615\r\nDTEND;VALUE=DATE:20250616');
    expect(calendar).toContain('DTSTAMP:20250501T100000Z');
    const presumptive = calculateAdvanceTax(100000, 0, 'FY2025-26', true);
    expect(presumptive.installments).toHaveLength(1);
    expect(presumptive.installments[0].dueDate).toBe('2026-03-15');
    expect(generateAdvanceTaxCalendar(calculateAdvanceTax(5000, 0, 'FY2025-26'), now)).toBeUndefined();
  });
});
