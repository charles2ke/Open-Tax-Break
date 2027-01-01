import { vdaRegimeApplies } from '@tax-break/tax-engine';
import type { SavedTaxReturn } from '../api';
import { formatInr } from '../format';

/** Saved returns side by side, oldest year first, with the regime recommended each time. */
export function SavedReturnsComparison({ returns }: { returns: SavedTaxReturn[] }) {
  if (returns.length < 2) return null;
  const sorted = [...returns].sort(
    (a, b) =>
      a.assessmentYear.localeCompare(b.assessmentYear) || a.createdAt.localeCompare(b.createdAt),
  );
  return (
    <section className="mt-6 overflow-x-auto rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-slate-900">Compare your saved returns</h2>
      <table className="mt-2 min-w-full divide-y divide-slate-200 text-sm text-slate-700">
        <thead>
          <tr className="text-left">
            <th className="py-2 pr-4 font-semibold">Year</th>
            <th className="py-2 pr-4 font-semibold">Return</th>
            <th className="py-2 pr-4 text-right font-semibold">Gross income</th>
            <th className="py-2 pr-4 text-right font-semibold">Old regime tax</th>
            <th className="py-2 pr-4 text-right font-semibold">New regime tax</th>
            <th className="py-2 pr-4 font-semibold">Recommended</th>
            <th className="py-2 text-right font-semibold">Effective rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {sorted.map(({ id, assessmentYear, label, input, result }) => {
            const recommended = result[result.recommendedRegime];
            const { capitalGains } = recommended;
            // Match the effective-rate denominator; other STCG is already in grossTotalIncome.
            const grossIncome =
              recommended.grossTotalIncome +
              capitalGains.equitySTCG +
              capitalGains.equityLTCG +
              capitalGains.otherLTCG +
              (vdaRegimeApplies(input.assessmentYear) ? (recommended.vda?.taxableGains ?? 0) : 0);
            return (
              <tr key={id}>
                <td className="py-2 pr-4">{assessmentYear}</td>
                <td className="py-2 pr-4">{label || `#${id}`}</td>
                <td className="py-2 pr-4 text-right">{formatInr(grossIncome)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(result.old.totalTaxLiability)}</td>
                <td className="py-2 pr-4 text-right">{formatInr(result.new.totalTaxLiability)}</td>
                <td className="py-2 pr-4 capitalize">{result.recommendedRegime}</td>
                <td className="py-2 text-right">{recommended.effectiveTaxRate.toFixed(2)}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
