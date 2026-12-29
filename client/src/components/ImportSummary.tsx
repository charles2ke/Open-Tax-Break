import { formatInr } from '../format';

interface Props {
  lines: Array<{ label: string; amount: number }>;
  warnings: string[];
}

/** What an imported statement contained, plus anything the parser was unsure about. */
export function ImportSummary({ lines, warnings }: Props) {
  return (
    <div className="mt-3 space-y-2 text-xs text-slate-700">
      <p className="font-medium text-emerald-700">Read from your statement:</p>
      <ul className="list-inside list-disc space-y-1">
        {lines
          .filter((line) => line.amount > 0)
          .map((line) => (
            <li key={line.label}>
              {line.label}: {formatInr(line.amount)}
            </li>
          ))}
      </ul>
      {warnings.map((warning) => (
        <p key={warning} className="text-amber-700">
          {warning}
        </p>
      ))}
      <p className="text-slate-500">
        Only empty fields were filled in. Anything you or another statement had already entered was
        kept, and differences are listed below.
      </p>
    </div>
  );
}
