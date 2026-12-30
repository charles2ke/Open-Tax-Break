import { useMemo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AssessmentYearConfig, TaxCalculationInput } from '@tax-break/tax-engine';
import { calculateMarginalRates, planContributions } from '@tax-break/tax-engine';
import { formatInr } from '../format';

const STEP = 100000;

/** What the next rupee of income costs, and what the unused deduction limits would save. */
export function PlanningSection({
  input,
  effectiveConfig,
}: {
  input: TaxCalculationInput;
  effectiveConfig?: AssessmentYearConfig;
}) {
  const plan = useMemo(
    () => (effectiveConfig ? planContributions(input, effectiveConfig) : undefined),
    [input, effectiveConfig],
  );
  const marginalRates = useMemo(
    () =>
      effectiveConfig
        ? calculateMarginalRates(input, STEP, 20, effectiveConfig).map((point) => ({
            extra: `+${point.extraIncome / STEP}L`,
            'Old Regime': Number(point.oldRegimeRate.toFixed(2)),
            'New Regime': Number(point.newRegimeRate.toFixed(2)),
          }))
        : undefined,
    [input, effectiveConfig],
  );
  if (!plan || !marginalRates) {
    return (
      <section className="mt-10">
        <h3 className="text-lg font-semibold text-slate-900">What if?</h3>
        <p className="mt-2 text-sm text-slate-600">
          Planning calculations are unavailable because this result has no exact effective tax
          configuration snapshot.
        </p>
      </section>
    );
  }

  return (
    <section className="mt-10 space-y-6">
      <h3 className="text-lg font-semibold text-slate-900">What if?</h3>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h4 className="text-base font-semibold text-slate-900">Use your remaining deductions</h4>
        {plan.options.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">
            You have already used the 80C, NPS and health insurance limits in full.
          </p>
        ) : (
          <>
            <div className="mt-2 overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm text-slate-700">
                <thead>
                  <tr className="text-left">
                    <th className="py-2 pr-4 font-semibold">Contribution</th>
                    <th className="py-2 pr-4 text-right font-semibold">Can still add</th>
                    <th className="py-2 pr-4 text-right font-semibold">Old regime tax saved</th>
                    <th className="py-2 text-right font-semibold">Saved per ₹1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {plan.options.map((option) => (
                    <tr key={option.id}>
                      <td className="py-2 pr-4">{option.label}</td>
                      <td className="py-2 pr-4 text-right">{formatInr(option.remaining)}</td>
                      <td className="py-2 pr-4 text-right">{formatInr(option.oldRegimeSaving)}</td>
                      <td className="py-2 text-right">₹{option.savingPerRupee.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-800">
              {plan.netSaving > 0
                ? `Adding all ${formatInr(plan.totalContribution)} would cut the tax you pay from ${formatInr(plan.taxNow)} to ${formatInr(plan.taxAfter)}, under the ${plan.regimeAfter} regime.`
                : 'Adding all of it would not lower the tax you pay: the new regime stays at least as cheap, and it does not allow these deductions.'}
            </p>
          </>
        )}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h4 className="text-base font-semibold text-slate-900">Tax on your next ₹1 lakh</h4>
        <p className="mt-1 text-xs text-slate-500">
          Marginal rate, including cess, on each extra ₹1 lakh of ordinary income. Peaks above the
          slab rate mark where a rebate is lost or a surcharge starts.
        </p>
        <div className="mt-3 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={marginalRates}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="extra" />
              <YAxis unit="%" />
              <Tooltip formatter={(value) => `${value}%`} />
              <Legend />
              <Line type="stepAfter" dataKey="Old Regime" stroke="#b45309" dot={false} />
              <Line type="stepAfter" dataKey="New Regime" stroke="#4f46e5" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
