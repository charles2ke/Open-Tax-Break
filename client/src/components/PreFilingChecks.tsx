import type { PreFilingIssue } from '@tax-break/tax-engine';

/** Lists what to look at before exporting or filing, with the warnings first. */
export function PreFilingChecks({ issues }: { issues: PreFilingIssue[] }) {
  if (issues.length === 0) return null;
  const sorted = [
    ...issues.filter((issue) => issue.severity === 'warning'),
    ...issues.filter((issue) => issue.severity === 'info'),
  ];
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;
  return (
    <section
      aria-label="Before you file"
      className={`mt-8 rounded-lg border p-5 ${
        warnings > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'
      }`}
    >
      <h3 className="text-base font-semibold text-slate-900">
        Before you file{warnings > 0 && ` (${warnings} to fix or confirm)`}
      </h3>
      <ul className="mt-2 space-y-2 text-sm text-slate-700">
        {sorted.map((issue) => (
          <li key={issue.id}>
            <span
              className={`font-semibold ${
                issue.severity === 'warning' ? 'text-amber-800' : 'text-slate-600'
              }`}
            >
              {issue.severity === 'warning' ? 'Warning' : 'Note'}:
            </span>{' '}
            {issue.message}
          </li>
        ))}
      </ul>
    </section>
  );
}
