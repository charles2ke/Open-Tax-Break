import { getConfig, toCapitalGainsInput } from '@tax-break/tax-engine';
import type { CapitalGainsStatementSummary } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { CapitalGainsStatementUpload } from './CapitalGainsStatementUpload';
import { NumberField } from './NumberField';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatRate(rate: number): string {
  return `${Number((rate * 100).toFixed(2))}%`;
}

/**
 * Fills only the kinds of income the statement covers, so a crypto report does not wipe the
 * totals of a share report uploaded before it.
 */
function applyStatement(form: FormState, summary: CapitalGainsStatementSummary): FormState {
  const hasEquity = summary.trades.some((trade) => trade.assetClass === 'equity');
  const hasOther = summary.trades.some((trade) => trade.assetClass === 'other');
  const imported = toCapitalGainsInput(summary.india);
  const { fno, intraday } = summary.trading;
  const hasFno = summary.trades.some((trade) => trade.assetClass === 'fno');
  const hasIntraday = summary.trades.some((trade) => trade.assetClass === 'intraday');
  const hasVda = summary.trades.some((trade) => trade.assetClass === 'vda');
  const reportsVdaTds = summary.trades.some(
    (trade) => trade.assetClass === 'vda' && trade.tds !== undefined,
  );
  const reportsVdaProceeds = summary.trades
    .filter((trade) => trade.assetClass === 'vda')
    .every((trade) => trade.proceedsReported);
  return {
    ...form,
    capitalGains: hasEquity || hasOther
      ? { ...form.capitalGains, ...imported }
      : form.capitalGains,
    business: {
      ...form.business,
      ...(hasFno ? { fnoProfitOrLoss: fno } : {}),
      ...(hasIntraday ? { intradayProfitOrLoss: intraday } : {}),
    },
    vda: hasVda
      ? {
          ...form.vda,
          ...summary.vda,
          saleConsideration: reportsVdaProceeds
            ? summary.vda.saleConsideration
            : form.vda.saleConsideration,
          tdsDeducted: reportsVdaTds ? summary.vda.tdsDeducted : form.vda.tdsDeducted,
        }
      : form.vda,
  };
}

export function CapitalGainsSection({ form, onChange }: Props) {
  const capitalGains = form.capitalGains;
  const config = getConfig(form.assessmentYear);
  const rates = config.capitalGains;

  const update = (patch: Partial<FormState['capitalGains']>) =>
    onChange((f) => ({ ...f, capitalGains: { ...f.capitalGains, ...patch } }));

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">6. Capital Gains</h2>
      <p className="text-xs text-slate-500">
        Gains from selling shares, mutual funds, property, or other capital assets during the
        year. Rates shown are the ones applicable to {config.label}.
      </p>
      <CapitalGainsStatementUpload
        variant="india"
        onImport={(summary) => {
          onChange((f) => applyStatement(f, summary));
        }}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Short-Term Capital Gains - Listed Equity/Equity MF (Sec 111A)"
          example="₹40,000"
          value={capitalGains.equitySTCG}
          onChange={(v) => update({ equitySTCG: v })}
          helpText={`Equity sold within 12 months. Taxed at a flat ${formatRate(rates.equitySTCGRate)}, regardless of your slab.`}
        />
        <NumberField
          label="Long-Term Capital Gains - Listed Equity/Equity MF (Sec 112A)"
          example="₹1,80,000"
          value={capitalGains.equityLTCG}
          onChange={(v) => update({ equityLTCG: v })}
          helpText={`Equity held over 12 months. First ${formatCurrency(rates.equityLTCGExemption)} exempt per year, balance taxed at ${formatRate(rates.equityLTCGRate)}.`}
        />
        <NumberField
          label="Short-Term Capital Gains - Other Assets"
          example="₹55,000"
          value={capitalGains.otherSTCG}
          onChange={(v) => update({ otherSTCG: v })}
          helpText="Debt funds, unlisted shares or property held short-term. Added to your income and taxed at slab rates."
        />
        <NumberField
          label="Long-Term Capital Gains - Other Assets (Sec 112)"
          example="₹3,00,000"
          value={capitalGains.otherLTCG}
          onChange={(v) => update({ otherLTCG: v })}
          helpText={`Debt funds, property or unlisted shares held long-term, taxed at ${formatRate(rates.otherLTCGRate)}. Indexation benefit is not modelled.`}
        />
        <NumberField
          label="Short-Term Capital Loss This Year"
          example="₹25,000"
          value={capitalGains.shortTermLoss}
          onChange={(v) => update({ shortTermLoss: v })}
          helpText="Enter as a positive amount. Set off against short-term and then long-term gains; the rest is carried forward for 8 years."
        />
        <NumberField
          label="Long-Term Capital Loss This Year"
          example="₹60,000"
          value={capitalGains.longTermLoss}
          onChange={(v) => update({ longTermLoss: v })}
          helpText="Enter as a positive amount. Set off against long-term gains only."
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Tax Already Paid (TDS / Self-Assessment)"
          example="₹1,05,000"
          value={form.taxAlreadyPaid}
          onChange={(v) => onChange((f) => ({ ...f, taxAlreadyPaid: v }))}
          helpText="TDS from Form 16 / Form 26AS plus any advance or self-assessment tax already paid. Used to estimate your advance tax schedule and 234B/234C interest."
        />
      </div>
    </section>
  );
}
