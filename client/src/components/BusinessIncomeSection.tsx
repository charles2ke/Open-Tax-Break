import type { PresumptiveScheme } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { NumberField } from './NumberField';

interface Props {
  form: FormState;
  onChange: (updater: (form: FormState) => FormState) => void;
}

const SCHEMES: { value: PresumptiveScheme; label: string }[] = [
  { value: '44AD', label: 'Section 44AD - business' },
  { value: '44ADA', label: 'Section 44ADA - specified profession' },
];

export function BusinessIncomeSection({ form, onChange }: Props) {
  const { business } = form;
  const update = (patch: Partial<FormState['business']>) =>
    onChange((f) => ({ ...f, business: { ...f.business, ...patch } }));

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900">7. Business & Trading</h2>
      <p className="text-xs text-slate-500">
        Freelance or business income, futures and options, and intraday trades. Enter a loss as a
        negative amount. An F&O or intraday report uploaded in the Capital gains step fills in the
        trading fields.
      </p>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={business.hasTradingActivity ?? false}
          onChange={(e) => update({ hasTradingActivity: e.target.checked })}
        />
        I traded F&O or intraday equity, even if the net result is zero.
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Futures & Options Profit or Loss"
          example="-₹45,000"
          min={Number.MIN_SAFE_INTEGER}
          value={business.fnoProfitOrLoss}
          onChange={(v) => update({ fnoProfitOrLoss: v })}
          helpText="Net result after brokerage and charges. Non-speculative business income, taxed at slab rates."
        />
        <NumberField
          label="Intraday Equity Profit or Loss"
          example="₹12,000"
          min={Number.MIN_SAFE_INTEGER}
          value={business.intradayProfitOrLoss}
          onChange={(v) => update({ intradayProfitOrLoss: v })}
          helpText="Speculative business income, taxed at slab rates. A loss can only be set off against speculative profit, for up to 4 years."
        />
        <NumberField
          label="Business or Professional Profit or Loss (Regular Books)"
          example="₹4,50,000"
          min={Number.MIN_SAFE_INTEGER}
          value={business.regularProfitOrLoss}
          onChange={(v) => update({ regularProfitOrLoss: v })}
          helpText="Net profit after expenses and depreciation. Leave empty for income under the presumptive scheme below."
        />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">Presumptive taxation</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="text-sm font-medium text-slate-700">Scheme</span>
          <select
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm"
            value={business.scheme}
            onChange={(e) => update({ scheme: e.target.value as PresumptiveScheme })}
          >
            {SCHEMES.map((scheme) => (
              <option key={scheme.value} value={scheme.value}>
                {scheme.label}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-slate-500">
            {business.scheme === '44AD'
              ? 'Income is taken as 6% of digital and 8% of cash turnover.'
              : 'Income is taken as 50% of gross receipts.'}
          </span>
        </label>
        <NumberField
          label="Receipts by Bank or Online"
          example="₹18,00,000"
          value={business.digitalReceipts}
          onChange={(v) => update({ digitalReceipts: v })}
        />
        <NumberField
          label="Receipts in Cash"
          example="₹1,00,000"
          value={business.cashReceipts}
          onChange={(v) => update({ cashReceipts: v })}
        />
      </div>
    </section>
  );
}
