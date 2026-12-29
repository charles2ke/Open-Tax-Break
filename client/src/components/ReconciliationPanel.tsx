import type { ReconciliationSources } from '@tax-break/tax-engine';
import { reconcile } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { toTaxCalculationInput } from '../formTypes';
import { formatInr } from '../format';

interface Props {
  form: FormState;
  sources: ReconciliationSources;
}

/** Compares the form with every imported statement and lists what does not match. */
export function ReconciliationPanel({ form, sources }: Props) {
  if (!sources.form26as && !sources.ais && !sources.form16) return null;
  const mismatches = reconcile(toTaxCalculationInput(form), sources);

  return (
    <section
      aria-label="Statement check"
      aria-live="polite"
      className={`rounded-lg border p-4 ${
        mismatches.length > 0 ? 'border-amber-300 bg-amber-50' : 'border-emerald-300 bg-emerald-50'
      }`}
    >
      <h3 className="text-sm font-semibold text-slate-900">Statement check</h3>
      {mismatches.length === 0 ? (
        <p className="mt-1 text-xs text-emerald-800">
          The amounts entered match the statements you imported.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-slate-600">
            These amounts differ from what was reported to the tax department. The list updates as
            you edit the form.
          </p>
          <ul className="mt-2 space-y-2 text-xs text-slate-700">
            {mismatches.map((mismatch) => (
              <li key={`${mismatch.source}-${mismatch.field}`}>
                <span
                  className={`font-semibold ${
                    mismatch.severity === 'warning' ? 'text-amber-800' : 'text-slate-600'
                  }`}
                >
                  {mismatch.severity === 'warning' ? 'Warning' : 'Check'}:
                </span>{' '}
                {mismatch.message} Entered {formatInr(mismatch.entered)}, reported{' '}
                {formatInr(mismatch.reported)}.
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
