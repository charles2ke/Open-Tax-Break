import { useRef, useState } from 'react';
import type { CapitalGainsStatementSummary } from '@tax-break/tax-engine';
import { listCapitalGainsFormats, parseCapitalGainsStatement } from '@tax-break/tax-engine';
import { useStatementRead } from '../useStatementRead';
import type { StatementReadPendingChange } from '../useStatementRead';

interface Props {
  /** Which set of totals the caller wants to apply to its form fields. */
  variant: 'india' | 'us';
  onImport: (summary: CapitalGainsStatementSummary) => void;
  onPendingChange: StatementReadPendingChange;
}

function formatAmount(amount: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Imports a broker, mutual fund or crypto exchange statement in any layout the tax engine has
 * registered, or the consolidated Form 1099-B CSV from a US broker. The file is parsed in the browser and never
 * uploaded anywhere.
 */
export function CapitalGainsStatementUpload({ variant, onImport, onPendingChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<CapitalGainsStatementSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const { isReading, beginRead, finishRead, isMounted } = useStatementRead(onPendingChange);
  const hasVdaManualReview = summary?.trades.some(
    (trade) =>
      trade.assetClass === 'vda' &&
      (trade.grossProceedsReported !== true ||
        trade.acquisitionCostReported !== true ||
        trade.gainNeedsManualReview === true),
  );

  const handleFile = async (file: File) => {
    const isCurrent = beginRead();
    if (!isCurrent) return;
    setError(null);
    setSummary(null);
    setFileName(file.name);
    try {
      if (/\.(pdf|xlsx?|ods)$/i.test(file.name)) {
        if (isMounted()) {
          setError(
            'Only CSV files can be read here. Export the capital gains / realised P&L statement as ' +
              'CSV from your broker and upload that file.',
          );
        }
        return;
      }
      const parsed = parseCapitalGainsStatement(await file.text());
      if (!isCurrent()) return;
      if (parsed.trades.length === 0) {
        if (isMounted()) setError('No closed positions were found in this file.');
        return;
      }
      const expectedCurrency = variant === 'india' ? 'INR' : 'USD';
      if (parsed.currency !== expectedCurrency) {
        const label = listCapitalGainsFormats().find((format) => format.id === parsed.format)?.label;
        if (isMounted()) {
          setError(
            `This looks like a different kind of statement (${label ?? parsed.format}). ` +
              (variant === 'india'
                ? 'Upload it in the US section instead.'
                : 'Upload it in the India section instead.'),
          );
        }
        return;
      }
      onImport(parsed);
      if (isMounted()) setSummary(parsed);
    } catch (err) {
      if (isCurrent() && isMounted()) {
        setError(
          err instanceof Error
            ? err.message
            : 'That file could not be read. Please upload the CSV statement from your broker.',
        );
      }
    } finally {
      finishRead();
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-indigo-300 bg-indigo-50/60 p-4">
      <h3 className="text-sm font-semibold text-slate-900">
        📈 Have your broker&apos;s capital gains statement?
      </h3>
      <p className="mt-1 text-xs text-slate-600">
        {variant === 'india'
          ? 'Export the capital gains or realised P&L report as CSV from your broker, mutual fund registrar or crypto exchange. The columns are recognised by name, so most tradewise layouts work, including F&O and intraday reports.'
          : 'Export the consolidated Form 1099-B as CSV from your broker and we will total your short-term and long-term gains for you.'}{' '}
        The file is read in your browser and never uploaded anywhere.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.txt,.tsv,text/csv,text/plain"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={isReading}
          onClick={() => inputRef.current?.click()}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
        >
          {isReading ? 'Reading…' : 'Upload capital gains statement'}
        </button>
        {fileName && <span className="text-xs text-slate-500">{fileName}</span>}
      </div>

      {error && <p className="mt-3 text-xs font-medium text-red-600">{error}</p>}

      {summary && (
        <div className="mt-3 space-y-2 text-xs text-slate-700">
          <p className="font-medium text-emerald-700">
            Imported {summary.trades.length} closed position
            {summary.trades.length === 1 ? '' : 's'}:
          </p>
          <ul className="list-inside list-disc space-y-1">
            {variant === 'india' ? (
              <>
                <li>
                  Equity short-term (Sec 111A):{' '}
                  {formatAmount(summary.india.equitySTCG, summary.currency)}
                </li>
                <li>
                  Equity long-term (Sec 112A):{' '}
                  {formatAmount(summary.india.equityLTCG, summary.currency)}
                </li>
                <li>
                  Other assets short-term: {formatAmount(summary.india.otherSTCG, summary.currency)}
                </li>
                <li>
                  Other assets long-term (Sec 112):{' '}
                  {formatAmount(summary.india.otherLTCG, summary.currency)}
                </li>
                {summary.trading.fno !== 0 && (
                  <li>
                    Futures and options → Business & trading:{' '}
                    {formatAmount(summary.trading.fno, summary.currency)}
                  </li>
                )}
                {summary.trading.intraday !== 0 && (
                  <li>
                    Intraday equity → Business & trading:{' '}
                    {formatAmount(summary.trading.intraday, summary.currency)}
                  </li>
                )}
                {summary.trades.some((trade) => trade.assetClass === 'vda') &&
                  (hasVdaManualReview ? (
                    <li>
                      Crypto → Crypto step: TDS{' '}
                      {formatAmount(summary.vda.tdsDeducted, summary.currency)}
                    </li>
                  ) : (
                    <li>
                      Crypto → Crypto step: gains {formatAmount(summary.vda.gains, summary.currency)},
                      losses {formatAmount(summary.vda.losses, summary.currency)}, TDS{' '}
                      {formatAmount(summary.vda.tdsDeducted, summary.currency)}
                    </li>
                  ))}
              </>
            ) : (
              <>
                <li>Short-term gains: {formatAmount(summary.us.shortTermGains, summary.currency)}</li>
                <li>Long-term gains: {formatAmount(summary.us.longTermGains, summary.currency)}</li>
              </>
            )}
          </ul>
          {summary.warnings
            .filter(
              (warning) =>
                !hasVdaManualReview || !warning.toLowerCase().includes('vda gain/loss totals'),
            )
            .map((warning) => (
              <p key={warning} className="text-amber-700">
                {warning}
              </p>
            ))}
          <p className="text-slate-500">
            {variant === 'india'
              ? 'Losses are shown as negative amounts and moved to the loss fields. Check the totals against your statement before filing; indexation is not applied.'
              : 'Losses are shown as negative amounts. Check the totals against your statement before filing; loss carryover is not applied.'}
          </p>
        </div>
      )}
    </div>
  );
}
