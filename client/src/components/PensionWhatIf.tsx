import { useState } from 'react';
import type { InternationalTaxCalculationInput } from '@tax-break/tax-engine';
import { estimatePensionSaving } from '@tax-break/tax-engine';
import { NumberField } from './NumberField';

interface Props {
  input: InternationalTaxCalculationInput;
  currency: string;
}

/** Tax saved by paying more into a pension, or a retirement account in the US. */
export function PensionWhatIf({ input, currency }: Props) {
  const [extra, setExtra] = useState(1000);
  if (input.country === 'singapore') return null;
  const saving = estimatePensionSaving(input, extra);
  const format = (amount: number, digits = 0) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: digits,
    }).format(amount);

  return (
    <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5 print:hidden">
      <h2 className="text-base font-semibold text-slate-900">What if I save more for retirement?</h2>
      <div className="mt-3 max-w-xs">
        <NumberField
          label={`Extra ${input.country === 'us' ? 'retirement' : 'pension'} contribution (${currency})`}
          value={extra}
          onChange={setExtra}
        />
      </div>
      {saving !== undefined && (
        <p className="mt-3 text-sm text-slate-700" aria-live="polite">
          {saving > 0
            ? `Your tax would fall by ${format(saving)}, or ${format(saving / extra, 2)} for each ${format(1)} contributed.`
            : 'This would not lower your tax. You may have reached a contribution limit or owe no income tax.'}
        </p>
      )}
      {input.country === 'us' && input.state && (
        <p className="mt-1 text-xs text-slate-500">
          State and local savings are not included: those estimates are based on gross income.
        </p>
      )}
    </section>
  );
}
