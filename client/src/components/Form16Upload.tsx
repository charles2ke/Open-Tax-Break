import { useState } from 'react';
import type { AssessmentYear, Form16Summary } from '@tax-break/tax-engine';
import { listAssessmentYears, parseForm16Text } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import { extractPdfText, isPasswordError } from '../pdfText';
import type { StatementReadPendingChange } from '../useStatementRead';
import { FileUploadCard } from './FileUploadCard';
import { ImportSummary } from './ImportSummary';

interface Props {
  assessmentYear: AssessmentYear;
  summary: Form16Summary | null;
  historicalFinancialYears: string[];
  onChange: (updater: (form: FormState) => FormState) => void;
  onImport: (summary: Form16Summary) => void;
  onPendingChange: StatementReadPendingChange;
}

export function form16YearMismatchWarning(
  financialYear: string | undefined,
  selectedYear: AssessmentYear,
): string | undefined {
  if (!financialYear || financialYear === selectedYear) return undefined;
  const isSupported = listAssessmentYears().some((year) => year === financialYear);
  return isSupported
    ? `This Form 16 is for ${financialYear}, but the selected financial year is ${selectedYear}. The selected year was left unchanged.`
    : `This Form 16 is for ${financialYear}, which is not supported and differs from the selected financial year ${selectedYear}. The selected year was left unchanged.`;
}

export function applyForm16(form: FormState, summary: Form16Summary): FormState {
  const { basic, hraReceived, lta, specialAllowance, perquisites, profitsInLieu } = form.salary;
  const salaryIsEmpty =
    basic +
      hraReceived +
      lta +
      specialAllowance +
      perquisites +
      profitsInLieu +
      form.esopRsu.perquisiteValue ===
    0;
  const { deductions } = form;
  return {
    ...form,
    // The exempt HRA stays in: the calculator works it out from the rent, and only for the old
    // regime.
    salary: salaryIsEmpty
      ? {
          ...form.salary,
          // 17(1) is the ordinary salary component. Keep 17(2) and 17(3) separate.
          specialAllowance: summary.salary,
          perquisites: summary.perquisites,
          profitsInLieu: summary.profitsInLieu,
        }
      : form.salary,
    deductions: {
      section80C: deductions.section80C || summary.deductions.section80C,
      section80CCD1B: deductions.section80CCD1B || summary.deductions.section80CCD1B,
      section80D: deductions.section80D,
      section80E: deductions.section80E || summary.deductions.section80E,
      section80G: deductions.section80G || summary.deductions.section80G,
    },
    taxAlreadyPaid: form.taxAlreadyPaid || summary.taxDeducted,
  };
}

export function Form16Upload({
  assessmentYear,
  summary,
  historicalFinancialYears,
  onChange,
  onImport,
  onPendingChange,
}: Props) {
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);

  const uploadedYears = new Set([
    ...historicalFinancialYears,
    ...(summary?.financialYear ? [summary.financialYear] : []),
  ]);
  const warnings = [...uploadedYears]
    .map((year) => form16YearMismatchWarning(year, assessmentYear))
    .filter((warning): warning is string => warning !== undefined);
  if (summary) warnings.push(...summary.warnings);

  return (
    <FileUploadCard
      title="💼 Have your Form 16?"
      description={
        <>
          Upload the <strong>PDF</strong> your employer issued, with Part B, and we will fill in your
          salary, deductions and TDS. A scanned copy cannot be read.
        </>
      }
      buttonLabel="Upload Form 16"
      accept=".pdf,.txt,application/pdf,text/plain"
      onPendingChange={onPendingChange}
      onFile={async (file, isCurrent, isMounted) => {
        let text: string;
        if (/\.txt$/i.test(file.name)) {
          text = await file.text();
        } else {
          try {
            text = await extractPdfText(file, password || undefined);
          } catch (error) {
            if (!isCurrent() || !isMounted()) return;
            if (isPasswordError(error)) {
              setNeedsPassword(true);
              throw new Error(
                'This PDF is locked. Enter its password below and choose the file again.',
              );
            }
            throw new Error('That PDF could not be read. Check that the file is not damaged.');
          }
        }
        const parsed = parseForm16Text(text);
        if (!isCurrent()) return;
        onImport(parsed);
        onChange((form) => applyForm16(form, parsed));
        if (isMounted()) {
          setPassword('');
          setNeedsPassword(false);
        }
      }}
    >
      {needsPassword && (
        <label className="mt-3 block text-xs font-medium text-slate-700">
          PDF password (often your PAN, or PAN and date of birth)
          <input
            type="password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 block w-56 rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm"
          />
        </label>
      )}
      {summary && (
        <ImportSummary
          lines={[
            { label: 'Salary under Section 17(1)', amount: summary.salary },
            { label: 'Perquisites under Section 17(2)', amount: summary.perquisites },
            { label: 'Profits in lieu under Section 17(3)', amount: summary.profitsInLieu },
            { label: 'HRA exemption (not filled in)', amount: summary.hraExemption },
            { label: 'Section 80C', amount: summary.deductions.section80C },
            { label: 'Section 80CCD(1B)', amount: summary.deductions.section80CCD1B },
            { label: 'Section 80D', amount: summary.deductions.section80D },
            { label: 'Section 80E', amount: summary.deductions.section80E },
            { label: 'Section 80G', amount: summary.deductions.section80G },
            { label: 'Tax deducted', amount: summary.taxDeducted },
          ]}
          warnings={warnings}
        />
      )}
    </FileUploadCard>
  );
}
