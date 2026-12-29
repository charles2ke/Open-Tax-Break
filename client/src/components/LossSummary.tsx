import type { LossEntry, LossKind, TaxBreakdown } from '@tax-break/tax-engine';
import { formatInr } from '../format';

const KIND_LABELS: Record<LossKind, string> = {
  business: 'Business or F&O',
  speculative: 'Intraday',
  shortTermCapital: 'Short-term capital',
  longTermCapital: 'Long-term capital',
  houseProperty: 'House property',
};

const HEAD_LABELS: Record<string, string> = {
  houseProperty: 'house property income',
  otherSources: 'other income',
  business: 'business income',
  speculative: 'intraday profit',
  equitySTCG: 'short-term equity gains',
  otherSTCG: 'other short-term gains',
  equityLTCG: 'long-term equity gains',
  otherLTCG: 'other long-term gains',
};

/** Losses used this year and what is left to carry into the next one. */
export function LossSummary({ breakdown }: { breakdown: TaxBreakdown }) {
  const { losses } = breakdown;
  if (!losses) return null;
  const used = [...losses.broughtForward, ...losses.currentYear];
  if (used.length + losses.carryForward.length + losses.expired.length === 0) return null;

  const remaining = (entries: LossEntry[], status: string) =>
    entries.map((entry, index) => (
      <tr key={`${status}-${index}`}>
        <td className="py-2 pr-4">{KIND_LABELS[entry.kind]}</td>
        <td className="py-2 pr-4">{entry.incurredIn}</td>
        <td className="py-2 pr-4">{status}</td>
        <td className="py-2 text-right">{formatInr(entry.amount)}</td>
      </tr>
    ));

  return (
    <section className="mt-10 overflow-x-auto">
      <h3 className="mb-2 text-lg font-semibold text-slate-900">
        Losses ({breakdown.regime} regime)
      </h3>
      <table className="min-w-full divide-y divide-slate-200 text-sm text-slate-700">
        <thead>
          <tr className="text-left">
            <th className="py-2 pr-4 font-semibold">Loss</th>
            <th className="py-2 pr-4 font-semibold">Year</th>
            <th className="py-2 pr-4 font-semibold">Use</th>
            <th className="py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {used.map((entry, index) => (
            <tr key={`used-${index}`}>
              <td className="py-2 pr-4">{KIND_LABELS[entry.kind]}</td>
              <td className="py-2 pr-4">{entry.incurredIn}</td>
              <td className="py-2 pr-4">
                Set off against {HEAD_LABELS[entry.against] ?? entry.against}
              </td>
              <td className="py-2 text-right">{formatInr(entry.amount)}</td>
            </tr>
          ))}
          {remaining(losses.carryForward, 'Carry forward to next year')}
          {remaining(losses.expired, 'Expires, cannot be used again')}
        </tbody>
      </table>
    </section>
  );
}
