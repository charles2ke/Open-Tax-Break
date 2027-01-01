import { AisSummary } from '../parsers/ais';
import { Form16Summary } from '../parsers/form16';
import { Form26ASSummary } from '../parsers/form26as';
import { TaxCalculationInput } from '../types';

export type ReconciliationSource = 'Form 26AS' | 'AIS' | 'Form 16';

export type ReconciliationField =
  | 'salary'
  | 'interest'
  | 'dividend'
  | 'rent'
  | 'business'
  | 'capitalGains'
  | 'vdaConsideration'
  | 'vdaTds'
  | 'taxPaid';

export interface ReconciliationSources {
  form26as?: Form26ASSummary;
  ais?: AisSummary;
  form16?: Form16Summary;
}

export interface ReconciliationMismatch {
  field: ReconciliationField;
  source: ReconciliationSource;
  entered: number;
  reported: number;
  /** `warning` is likely to draw a notice or lose a credit; `info` is worth a look. */
  severity: 'warning' | 'info';
  message: string;
}

/** Differences up to ₹100 or 1% of the reported amount are treated as rounding. */
const ABSOLUTE_TOLERANCE = 100;
const RELATIVE_TOLERANCE = 0.01;

function differs(entered: number, reported: number): boolean {
  return Math.abs(entered - reported) > Math.max(ABSOLUTE_TOLERANCE, reported * RELATIVE_TOLERANCE);
}

function sum(...values: Array<number | undefined>): number {
  return values.reduce<number>((total, value) => total + (value ?? 0), 0);
}

/**
 * Compares the income and tax credits entered with what employers, banks and exchanges reported.
 * Only amounts a statement actually carries are compared.
 */
export function reconcile(
  input: TaxCalculationInput,
  sources: ReconciliationSources,
): ReconciliationMismatch[] {
  const { form26as, ais, form16 } = sources;
  const mismatches: ReconciliationMismatch[] = [];

  const compareIncome = (
    field: ReconciliationField,
    label: string,
    source: ReconciliationSource,
    entered: number,
    reported: number | undefined,
  ) => {
    if (!reported || !differs(entered, reported)) return;
    const under = entered < reported;
    mismatches.push({
      field,
      source,
      entered,
      reported,
      severity: under ? 'warning' : 'info',
      message: under
        ? `${label} entered is lower than ${source} reports.`
        : `${label} entered is higher than ${source} reports.`,
    });
  };

  const salary = input.salary;
  const grossSalary = sum(
    salary?.basic,
    salary?.hraReceived,
    salary?.lta,
    salary?.specialAllowance,
    salary?.otherTaxableAllowances,
    salary?.perquisites,
    salary?.profitsInLieu,
    input.esopRsu?.perquisiteValue,
  );
  compareIncome('salary', 'Salary', 'Form 26AS', grossSalary, form26as?.salaryIncome);
  compareIncome('salary', 'Salary', 'AIS', grossSalary, ais?.totals.salary);
  compareIncome('salary', 'Salary', 'Form 16', grossSalary, form16?.grossSalary);

  const interest = sum(input.otherIncome?.savingsInterest, input.otherIncome?.otherInterest);
  compareIncome('interest', 'Interest', 'Form 26AS', interest, form26as?.interestIncome);
  compareIncome(
    'interest',
    'Interest',
    'AIS',
    interest,
    ais && ais.totals.savingsInterest + ais.totals.otherInterest,
  );

  const dividend = sum(input.otherIncome?.dividendIncome);
  compareIncome('dividend', 'Dividend income', 'Form 26AS', dividend, form26as?.dividendIncome);
  compareIncome('dividend', 'Dividend income', 'AIS', dividend, ais?.totals.dividend);

  const vdaSales = sum(input.vda?.saleConsideration);
  const section194S = form26as?.sections.find((entry) => entry.section === '194S');
  const reported194S = section194S?.amountPaid;
  compareIncome('vdaConsideration', 'Crypto sale value', 'Form 26AS', vdaSales, reported194S);
  compareIncome(
    'vdaTds',
    'VDA TDS',
    'Form 26AS',
    sum(input.vda?.tdsDeducted),
    section194S?.taxDeducted,
  );
  compareIncome(
    'vdaTds',
    'VDA TDS',
    'AIS',
    sum(input.vda?.tdsDeducted),
    ais?.vdaTaxDeducted,
  );
  compareIncome('vdaConsideration', 'Crypto sale value', 'AIS', vdaSales, ais?.totals.vda);

  const flagMissing = (
    field: ReconciliationField,
    entered: number,
    reported: number,
    isDeclared: boolean,
    message: string,
  ) => {
    if (reported <= ABSOLUTE_TOLERANCE || isDeclared) return;
    mismatches.push({ field, source: 'AIS', entered, reported, severity: 'warning', message });
  };
  if (ais) {
    const rent =
      input.houseProperty?.type === 'let-out' ? sum(input.houseProperty.annualRentReceived) : 0;
    compareIncome('rent', 'Rent', 'AIS', rent, ais.totals.rent);
    const business = input.businessIncome;
    flagMissing(
      'business',
      0,
      ais.totals.businessReceipts,
      Boolean(
        sum(business?.presumptive?.digitalReceipts, business?.presumptive?.cashReceipts) ||
        business?.regularProfitOrLoss,
      ),
      'AIS reports business or professional receipts, but no business income is entered.',
    );
    const hasCapitalGains = Object.values(input.capitalGains ?? {}).some(
      (amount) => (amount ?? 0) !== 0,
    );
    const employerShareGains =
      (input.esopRsu?.shortTermGain ?? 0) !== 0 ||
      (input.esopRsu?.longTermGain ?? 0) !== 0;
    const hasIndianEmployerShareGains =
      employerShareGains &&
      (input.esopRsu?.gainSource === 'indianListed' ||
        input.esopRsu?.gainSource === 'indianUnlisted');
    const hasIntradayActivity = (input.businessIncome?.intradayProfitOrLoss ?? 0) !== 0;
    const needsActivityConfirmation =
      (employerShareGains && input.esopRsu?.gainSource === undefined) ||
      input.businessIncome?.hasTradingActivity === true;
    const hasDeclaredSecuritiesActivity =
      hasCapitalGains || hasIndianEmployerShareGains || hasIntradayActivity;

    if (needsActivityConfirmation && !hasDeclaredSecuritiesActivity) {
      if (ais.totals.securitiesSale > ABSOLUTE_TOLERANCE) {
        mismatches.push({
          field: 'capitalGains',
          source: 'AIS',
          entered: 0,
          reported: ais.totals.securitiesSale,
          severity: 'info',
          message:
            'AIS reports sales of securities and related activity is entered. Confirm that the sales are reported under the correct income category.',
        });
      }
    } else {
      flagMissing(
        'capitalGains',
        0,
        ais.totals.securitiesSale,
        hasDeclaredSecuritiesActivity,
        'AIS reports sales of securities, but no capital gain or loss is entered.',
      );
    }
  }

  const taxPaid = sum(input.taxAlreadyPaid);
  if (form26as && differs(taxPaid, form26as.totalTaxPaid)) {
    const excess = taxPaid > form26as.totalTaxPaid;
    mismatches.push({
      field: 'taxPaid',
      source: 'Form 26AS',
      entered: taxPaid,
      reported: form26as.totalTaxPaid,
      severity: 'warning',
      message: excess
        ? 'Tax already paid is more than Form 26AS shows; the excess credit is likely to be denied.'
        : 'Tax already paid is less than Form 26AS shows; you may be missing a credit.',
    });
  }
  // AIS and Form 16 leave out challans and other payers, so only a shortfall means something.
  const flagUnclaimed = (source: ReconciliationSource, reported: number | undefined) => {
    if (!reported || taxPaid >= reported || !differs(taxPaid, reported)) return;
    mismatches.push({
      field: 'taxPaid',
      source,
      entered: taxPaid,
      reported,
      severity: 'warning',
      message: `Tax already paid is less than the tax deducted in ${source}; you may be missing a credit.`,
    });
  };
  flagUnclaimed('AIS', ais?.taxDeducted);
  flagUnclaimed('Form 16', form16?.taxDeducted);

  return mismatches;
}
