import { getConfig } from '@tax-break/tax-engine';
import type { CapitalGainsStatementSummary } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import type { StatementReadPendingChange } from '../useStatementRead';
import { applyCapitalGainsImport, setManualCapitalLoss } from '../imports';
import { CapitalGainsStatementUpload } from './CapitalGainsStatementUpload';
import { NumberField } from './NumberField';
import { VdaManualReviewNotice } from './VdaSection';
import type { VdaReviewStatus } from './VdaSection';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
  onPendingChange: StatementReadPendingChange;
  reviewStatus: VdaReviewStatus;
  onReviewConfirmed: () => void;
  onReviewStatusChange: (summary: CapitalGainsStatementSummary) => void;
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

export function updateVdaReviewStatus(
  reviewStatus: VdaReviewStatus,
  summary: CapitalGainsStatementSummary,
): VdaReviewStatus {
  const vdaTrades = summary.trades.filter((trade) => trade.assetClass === 'vda');
  return {
    gainLossTotals:
      reviewStatus.gainLossTotals ||
      vdaTrades.some(
        (trade) =>
          trade.grossProceedsReported !== true ||
          trade.acquisitionCostReported !== true ||
          trade.gainNeedsManualReview === true,
      ),
    saleConsideration:
      reviewStatus.saleConsideration ||
      vdaTrades.some((trade) => trade.grossProceedsReported !== true),
  };
}

export function CapitalGainsSection({
  form,
  onChange,
  onPendingChange,
  reviewStatus,
  onReviewConfirmed,
  onReviewStatusChange,
}: Props) {
  const capitalGains = form.capitalGains;
  const config = getConfig(form.assessmentYear);
  const rates = config.capitalGains;

  const update = (patch: Partial<FormState['capitalGains']>) =>
    onChange((f) => ({ ...f, capitalGains: { ...f.capitalGains, ...patch } }));

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">6. Capital Gains</h2>
      <p className="text-xs text-slate-500">
        Gains from selling shares, mutual funds, property, or other capital assets during the year.
        Rates shown are the ones applicable to {config.label}.
      </p>
      {(reviewStatus.gainLossTotals || reviewStatus.saleConsideration) && (
        <VdaManualReviewNotice
          reviewStatus={reviewStatus}
          onReviewConfirmed={onReviewConfirmed}
        />
      )}
      <CapitalGainsStatementUpload
        variant="india"
        onPendingChange={onPendingChange}
        onImport={(summary) => {
          onReviewStatusChange(summary);
          onChange((f) => applyCapitalGainsImport(f, summary));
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
          label="Manual Short-Term Capital Loss This Year"
          example="₹25,000"
          value={form.capitalGainsLosses.manual.shortTerm}
          onChange={(v) => onChange((f) => setManualCapitalLoss(f, 'shortTerm', v))}
          helpText="Enter manual losses as a positive amount. Imported short-term losses are added separately; the total is set off against short-term and then long-term gains."
        />
        <p className="self-end text-xs text-slate-600">
          Imported:{' '}
          {formatCurrency(
            form.capitalGainsLosses.imported.equity.shortTerm +
              form.capitalGainsLosses.imported.other.shortTerm,
          )}{' '}
          · Total short-term loss: {formatCurrency(capitalGains.shortTermLoss)}
        </p>
        <NumberField
          label="Manual Long-Term Capital Loss This Year"
          example="₹60,000"
          value={form.capitalGainsLosses.manual.longTerm}
          onChange={(v) => onChange((f) => setManualCapitalLoss(f, 'longTerm', v))}
          helpText="Enter manual losses as a positive amount. Imported long-term losses are added separately and can be replaced by re-importing the relevant asset class."
        />
        <p className="self-end text-xs text-slate-600">
          Imported:{' '}
          {formatCurrency(
            form.capitalGainsLosses.imported.equity.longTerm +
              form.capitalGainsLosses.imported.other.longTerm,
          )}{' '}
          · Total long-term loss: {formatCurrency(capitalGains.longTermLoss)}
        </p>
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
