import type { FormState } from '../formTypes';
import { formatInr } from '../format';
import { NumberField } from './NumberField';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
  reviewStatus: VdaReviewStatus;
  onReviewConfirmed: () => void;
}

export interface VdaReviewStatus {
  gainLossTotals: boolean;
  saleConsideration: boolean;
}

interface NoticeProps {
  reviewStatus: VdaReviewStatus;
  onReviewConfirmed: () => void;
}

export function VdaManualReviewNotice({ reviewStatus, onReviewConfirmed }: NoticeProps) {
  return (
    <div
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
    >
      {reviewStatus.gainLossTotals && (
        <p>
          Gain/loss totals from the flagged statement were not imported, and existing gain and loss
          values were left unchanged.
        </p>
      )}
      {reviewStatus.saleConsideration && (
        <p className={reviewStatus.gainLossTotals ? 'mt-1' : undefined}>
          Gross proceeds were unknown in a flagged row, so existing sale consideration was left
          unchanged. Check the Crypto-step sale value against your source statement.
        </p>
      )}
      <p className="mt-1">
        Verify or correct these values against your source statement; this reminder does not block
        calculation.
      </p>
      <button
        type="button"
        onClick={onReviewConfirmed}
        className="mt-2 font-semibold underline underline-offset-2"
      >
        I reviewed or corrected the crypto figures
      </button>
    </div>
  );
}

export function VdaSection({ form, onChange, reviewStatus, onReviewConfirmed }: Props) {
  const { vda } = form;
  const update = (patch: Partial<FormState['vda']>) =>
    onChange((f) => ({ ...f, vda: { ...f.vda, ...patch } }));
  const expectedTds = Math.round(vda.saleConsideration * 0.01);

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">8. Crypto & Virtual Digital Assets</h2>
      <p className="text-xs text-slate-500">
        Gains are taxed at a flat 30% plus cess from FY 2022-23, in both regimes. Only the purchase
        cost is deductible, and losses cannot be set off against anything. A crypto exchange report
        uploaded in the Capital gains step fills in these fields.
      </p>
      {(reviewStatus.gainLossTotals || reviewStatus.saleConsideration) && (
        <VdaManualReviewNotice
          reviewStatus={reviewStatus}
          onReviewConfirmed={onReviewConfirmed}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Total Gains"
          example="₹80,000"
          value={vda.gains}
          onChange={(v) => update({ gains: v })}
          helpText="Add up only the transfers sold at a profit. Do not subtract losses."
        />
        <NumberField
          label="Total Losses"
          example="₹30,000"
          value={vda.losses}
          onChange={(v) => update({ losses: v })}
          helpText="Reported for information; it does not reduce your tax."
        />
        <NumberField
          label="Total Sale Value"
          example="₹5,00,000"
          value={vda.saleConsideration}
          onChange={(v) => update({ saleConsideration: v })}
          helpText="Used to check the 1% TDS under Section 194S."
        />
        <NumberField
          label="TDS on Crypto Sales (Sec 194S)"
          example="₹5,000"
          value={vda.tdsDeducted}
          onChange={(v) => update({ tdsDeducted: v })}
          helpText="Include this amount in Tax Already Paid (Capital gains step) as well, or you will not get credit for it."
        />
      </div>
      {vda.saleConsideration > 0 && (
        <p
          className={`text-xs font-medium ${
            Math.abs(vda.tdsDeducted - expectedTds) <= 1 ? 'text-emerald-700' : 'text-amber-700'
          }`}
        >
          1% of the sale value is {formatInr(expectedTds)}; TDS entered is{' '}
          {formatInr(vda.tdsDeducted)}.
          {Math.abs(vda.tdsDeducted - expectedTds) > 1 &&
            ' Check the exchange statement: small yearly totals are exempt from TDS.'}
        </p>
      )}
    </section>
  );
}
