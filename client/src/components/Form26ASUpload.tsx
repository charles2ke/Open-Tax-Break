import { useEffect, useRef, useState } from 'react';
import type { Form26ASSummary } from '@tax-break/tax-engine';
import { parseForm26AS } from '@tax-break/tax-engine';
import { fetchForm26AS, getIntegrationStatus } from '../api';
import type { FormState } from '../formTypes';
import { applyForm26ASSummary } from '../imports';
import { useStatementRead } from '../useStatementRead';
import type { StatementReadPendingChange } from '../useStatementRead';

interface Props {
  assessmentYear: string;
  onChange: (updater: (form: FormState) => FormState) => void;
  /** Receives the parsed statement so it can be reconciled with the form later. */
  onImport: (summary: Form26ASSummary) => void;
  onPendingChange: StatementReadPendingChange;
}

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function Form26ASUpload({
  assessmentYear,
  onChange,
  onImport,
  onPendingChange,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [summary, setSummary] = useState<Form26ASSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [portalAvailable, setPortalAvailable] = useState(false);
  const [pan, setPan] = useState('');
  const [fetching, setFetching] = useState(false);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const { isReading, beginRead, finishRead, isMounted } = useStatementRead(onPendingChange);

  useEffect(() => {
    let cancelled = false;
    void getIntegrationStatus().then((status) => {
      if (!cancelled) setPortalAvailable(status?.form26ASDownload ?? false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePortalFetch = async () => {
    const isCurrent = beginRead();
    if (!isCurrent) return;
    setError(null);
    setSummary(null);
    setFileName(null);
    setFetching(true);
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    try {
      const parsed = await fetchForm26AS(assessmentYear, pan.trim().toUpperCase(), controller.signal);
      if (!isCurrent()) return;
      onChange((form) => applyForm26ASSummary(form, parsed));
      onImport(parsed);
      if (isMounted()) setSummary(parsed);
    } catch (err) {
      if (isCurrent() && isMounted()) {
        setError(
          controller.signal.aborted
            ? 'The Form 26AS download was cancelled.'
            : err instanceof Error
            ? err.message
            : 'Form 26AS could not be downloaded. Please upload the statement instead.',
        );
      }
    } finally {
      fetchAbortRef.current = null;
      if (isCurrent() && isMounted()) setFetching(false);
      finishRead();
    }
  };

  const handleFile = async (file: File) => {
    const isCurrent = beginRead();
    if (!isCurrent) return;
    setError(null);
    setSummary(null);
    setFileName(file.name);
    try {
      if (/\.pdf$/i.test(file.name)) {
        if (isMounted()) {
          setError(
            'PDF statements cannot be read here. On TRACES choose "Text" as the View As / download format and upload that file (a .txt or .csv).',
          );
        }
        return;
      }
      const contents = await file.text();
      if (!isCurrent()) return;
      const parsed = parseForm26AS(contents);
      if (parsed.sections.length === 0 && parsed.advanceAndSelfAssessmentTax === 0) {
        if (isMounted()) {
          setError(
            'No TDS entries were found in this file. Please upload the text (.txt) or CSV export of Form 26AS downloaded from TRACES.',
          );
        }
        return;
      }
      onChange((form) => applyForm26ASSummary(form, parsed));
      onImport(parsed);
      if (isMounted()) setSummary(parsed);
    } catch {
      if (isCurrent() && isMounted()) {
        setError('That file could not be read. Please upload the text or CSV export of Form 26AS.');
      }
    } finally {
      finishRead();
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-indigo-300 bg-indigo-50/60 p-4">
      <h3 className="text-sm font-semibold text-slate-900">
        📄 Have your Form 26AS? Fill the form automatically
      </h3>
      <p className="mt-1 text-xs text-slate-600">
        Form 26AS is your annual tax statement from the income tax portal (Login → e-File → Income
        Tax Returns → View Form 26AS → select the assessment year → download as{' '}
        <strong>Text</strong>). Upload that <code>.txt</code> or <code>.csv</code> file and we will
        fill in your salary, interest, dividends and the tax already deducted. The file is read in
        your browser and never uploaded anywhere.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <input
          ref={inputRef}
          type="file"
          accept=".txt,.csv,.tsv,text/plain,text/csv"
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
          {isReading && !fetching ? 'Reading…' : 'Upload Form 26AS'}
        </button>
        {fileName && <span className="text-xs text-slate-500">{fileName}</span>}
      </div>

      {portalAvailable && (
        <div className="mt-3 border-t border-indigo-200 pt-3">
          <p className="text-xs text-slate-600">
            This deployment is connected to an authorised e-filing intermediary, so we can download
            Form 26AS for you instead. Enter the PAN the statement belongs to.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={pan}
              onChange={(e) => setPan(e.target.value)}
              placeholder="ABCDE1234F"
              maxLength={10}
              className="w-40 rounded-md border border-slate-300 px-3 py-2 text-sm uppercase shadow-sm"
            />
            <button
              type="button"
              disabled={isReading || pan.trim().length !== 10}
              onClick={() => void handlePortalFetch()}
              className="rounded-md border border-indigo-600 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {fetching ? 'Fetching…' : 'Fetch from the portal'}
            </button>
            {fetching && (
              <button
                type="button"
                onClick={() => fetchAbortRef.current?.abort()}
                className="rounded-md border border-slate-400 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel download
              </button>
            )}
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-xs font-medium text-red-600">{error}</p>}

      {summary && (
        <div className="mt-3 space-y-2 text-xs text-slate-700">
          <p className="font-medium text-emerald-700">
            Imported {summary.sections.length} section
            {summary.sections.length === 1 ? '' : 's'} from your statement:
          </p>
          <ul className="list-inside list-disc space-y-1">
            <li>Salary reported (Sec 192): {formatCurrency(summary.salaryIncome)}</li>
            <li>
              Interest → Fixed deposit / other interest: {formatCurrency(summary.interestIncome)}
            </li>
            <li>Dividends → Dividend income: {formatCurrency(summary.dividendIncome)}</li>
            <li>Other receipts → Other income: {formatCurrency(summary.otherIncome)}</li>
            <li>TDS and challans → Tax already paid: {formatCurrency(summary.totalTaxPaid)}</li>
          </ul>
          <p className="text-slate-500">
            Form 26AS does not show your salary breakup. If salary is empty, the whole salary is
            added as special allowance; otherwise your existing salary is preserved. Move your
            basic pay and HRA into their own fields if you want to claim the HRA exemption, and add
            your 80C/80D deductions yourself.
          </p>
        </div>
      )}
    </div>
  );
}
