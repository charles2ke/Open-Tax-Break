import type { CapitalGainsStatementSummary, Form26ASSummary } from '@tax-break/tax-engine';
import type { FormState } from './formTypes';

type LossContributions = FormState['capitalGainsLosses']['imported'];

const EMPTY_LOSS_CONTRIBUTIONS: LossContributions = {
  equity: { shortTerm: 0, longTerm: 0 },
  other: { shortTerm: 0, longTerm: 0 },
};

function loss(value: number): number {
  return Math.max(0, -value);
}

function totalImportedLosses(imported: LossContributions, term: 'shortTerm' | 'longTerm') {
  return imported.equity[term] + imported.other[term];
}

export function setManualCapitalLoss(
  form: FormState,
  term: 'shortTerm' | 'longTerm',
  manualAmount: number,
): FormState {
  const imported = form.capitalGainsLosses?.imported ?? EMPTY_LOSS_CONTRIBUTIONS;
  const manual = Math.max(0, manualAmount);
  const losses = {
    manual: {
      ...(form.capitalGainsLosses?.manual ?? { shortTerm: 0, longTerm: 0 }),
      [term]: manual,
    },
    imported,
  };
  return {
    ...form,
    capitalGainsLosses: losses,
    capitalGains: {
      ...form.capitalGains,
      [term === 'shortTerm' ? 'shortTermLoss' : 'longTermLoss']:
        manual + totalImportedLosses(imported, term),
    },
  };
}

export function applyCapitalGainsImport(
  form: FormState,
  summary: CapitalGainsStatementSummary,
): FormState {
  const hasEquity = summary.trades.some((trade) => trade.assetClass === 'equity');
  const hasOther = summary.trades.some((trade) => trade.assetClass === 'other');
  const hasFno = summary.trades.some((trade) => trade.assetClass === 'fno');
  const hasIntraday = summary.trades.some((trade) => trade.assetClass === 'intraday');
  const hasVda = summary.trades.some((trade) => trade.assetClass === 'vda');
  const reportsVdaTds = summary.trades.some(
    (trade) => trade.assetClass === 'vda' && trade.tds !== undefined,
  );
  const vdaTrades = summary.trades.filter((trade) => trade.assetClass === 'vda');
  const reportsVdaProceeds =
    vdaTrades.length > 0 && vdaTrades.every((trade) => trade.grossProceedsReported === true);
  const reportsVdaGains =
    vdaTrades.length > 0 &&
    vdaTrades.every(
      (trade) =>
        trade.grossProceedsReported === true &&
        trade.acquisitionCostReported === true &&
        trade.gainNeedsManualReview !== true,
    );
  const previousImported = form.capitalGainsLosses?.imported ?? EMPTY_LOSS_CONTRIBUTIONS;
  const imported: LossContributions = {
    equity: hasEquity
      ? {
          shortTerm: loss(summary.india.equitySTCG),
          longTerm: loss(summary.india.equityLTCG),
        }
      : previousImported.equity,
    other: hasOther
      ? {
          shortTerm: loss(summary.india.otherSTCG),
          longTerm: loss(summary.india.otherLTCG),
        }
      : previousImported.other,
  };
  const manual = form.capitalGainsLosses?.manual ?? {
    shortTerm: Math.max(
      0,
      form.capitalGains.shortTermLoss - totalImportedLosses(previousImported, 'shortTerm'),
    ),
    longTerm: Math.max(
      0,
      form.capitalGains.longTermLoss - totalImportedLosses(previousImported, 'longTerm'),
    ),
  };
  const { fno, intraday } = summary.trading;

  return {
    ...form,
    capitalGainsLosses: { manual, imported },
    capitalGains: {
      ...form.capitalGains,
      ...(hasEquity
        ? {
            equitySTCG: Math.max(0, summary.india.equitySTCG),
            equityLTCG: Math.max(0, summary.india.equityLTCG),
          }
        : {}),
      ...(hasOther
        ? {
            otherSTCG: Math.max(0, summary.india.otherSTCG),
            otherLTCG: Math.max(0, summary.india.otherLTCG),
          }
        : {}),
      shortTermLoss: manual.shortTerm + totalImportedLosses(imported, 'shortTerm'),
      longTermLoss: manual.longTerm + totalImportedLosses(imported, 'longTerm'),
    },
    business: {
      ...form.business,
      hasTradingActivity: form.business.hasTradingActivity || hasFno || hasIntraday,
      ...(hasFno ? { fnoProfitOrLoss: fno } : {}),
      ...(hasIntraday ? { intradayProfitOrLoss: intraday } : {}),
    },
    vda: hasVda
      ? {
          ...form.vda,
          ...summary.vda,
          gains: reportsVdaGains ? summary.vda.gains : form.vda.gains,
          losses: reportsVdaGains ? summary.vda.losses : form.vda.losses,
          saleConsideration: reportsVdaProceeds
            ? summary.vda.saleConsideration
            : form.vda.saleConsideration,
          tdsDeducted: reportsVdaTds ? summary.vda.tdsDeducted : form.vda.tdsDeducted,
        }
      : form.vda,
  };
}

export function applyForm26ASSummary(form: FormState, summary: Form26ASSummary): FormState {
  const { basic, hraReceived, lta, specialAllowance, perquisites, profitsInLieu } = form.salary;
  const salaryIsEmpty =
    basic +
      hraReceived +
      lta +
      specialAllowance +
      perquisites +
      profitsInLieu +
      form.esopRsu.perquisiteValue ===
    0;
  return {
    ...form,
    salary: salaryIsEmpty
      ? {
          ...form.salary,
          // Form 26AS reports gross salary, not its component breakdown.
          specialAllowance: summary.salaryIncome,
        }
      : form.salary,
    otherIncome: {
      ...form.otherIncome,
      otherInterest: summary.interestIncome || form.otherIncome.otherInterest,
      dividendIncome: summary.dividendIncome || form.otherIncome.dividendIncome,
      otherIncome: summary.otherIncome || form.otherIncome.otherIncome,
    },
    vda: {
      ...form.vda,
      saleConsideration: form.vda.saleConsideration || summary.vdaSaleConsideration,
      tdsDeducted: form.vda.tdsDeducted || summary.vdaTaxDeducted,
    },
    taxAlreadyPaid: summary.totalTaxPaid,
  };
}
