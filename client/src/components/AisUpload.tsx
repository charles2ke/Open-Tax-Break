import type { AssessmentYear, AisSummary } from '@tax-break/tax-engine';
import { listAssessmentYears, parseAis } from '@tax-break/tax-engine';
import type { FormState } from '../formTypes';
import type { StatementReadPendingChange } from '../useStatementRead';
import { FileUploadCard } from './FileUploadCard';
import { ImportSummary } from './ImportSummary';

interface Props {
  assessmentYear: AssessmentYear;
  historicalFinancialYears: string[];
  historicalYearWarnings: string[];
  summary: AisSummary | null;
  showSummary: boolean;
  onSummaryVisibilityChange: (visible: boolean) => void;
  onChange: (updater: (form: FormState) => FormState) => void;
  onImport: (summary: AisSummary) => void;
  onPendingChange: StatementReadPendingChange;
}

export function aisYearMismatchWarning(
  financialYear: string | undefined,
  selectedYear: AssessmentYear,
): string | undefined {
  if (!financialYear || financialYear === selectedYear) return undefined;
  const isSupported = listAssessmentYears().some((year) => year === financialYear);
  return isSupported
    ? `This AIS is for ${financialYear}, but the selected financial year is ${selectedYear}. The selected year was left unchanged.`
    : `This AIS is for ${financialYear}, which is not supported and differs from the selected financial year ${selectedYear}. The selected year was left unchanged.`;
}

export function aisYearMismatchWarnings(
  financialYears: Iterable<string>,
  selectedYear: AssessmentYear,
): string[] {
  return [...new Set(financialYears)]
    .map((year) => aisYearMismatchWarning(year, selectedYear))
    .filter((warning): warning is string => warning !== undefined);
}

export function applyAis(form: FormState, summary: AisSummary): FormState {
  const { totals } = summary;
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
  const { savingsInterest, otherInterest, dividendIncome } = form.otherIncome;
  const interestIsEmpty = savingsInterest + otherInterest === 0;
  return {
    ...form,
    salary: salaryIsEmpty
      ? {
          ...form.salary,
          specialAllowance: totals.salary,
        }
      : form.salary,
    otherIncome: {
      ...form.otherIncome,
      savingsInterest: interestIsEmpty ? totals.savingsInterest : savingsInterest,
      otherInterest: interestIsEmpty ? totals.otherInterest : otherInterest,
      dividendIncome: dividendIncome || totals.dividend,
    },
    vda: {
      ...form.vda,
      saleConsideration: form.vda.saleConsideration || totals.vda,
      tdsDeducted: form.vda.tdsDeducted || summary.vdaTaxDeducted,
    },
    taxAlreadyPaid: form.taxAlreadyPaid || summary.taxDeducted,
  };
}

export function AisUpload({
  assessmentYear,
  historicalFinancialYears,
  historicalYearWarnings,
  summary,
  showSummary,
  onSummaryVisibilityChange,
  onChange,
  onImport,
  onPendingChange,
}: Props) {
  const uploadedYears = new Set([
    ...historicalFinancialYears,
    ...(summary?.financialYear ? [summary.financialYear] : []),
  ]);
  const warnings = aisYearMismatchWarnings(uploadedYears, assessmentYear);
  warnings.push(...historicalYearWarnings);
  if (summary && showSummary) warnings.push(...summary.warnings);
  const distinctWarnings = [...new Set(warnings)];

  return (
    <FileUploadCard
      title="🧾 Have your AIS or TIS?"
      description={
        <>
          The Annual Information Statement lists what banks, employers, registrars and exchanges
          reported about you. Upload it as <strong>CSV</strong>, or as the JSON opened in the income
          tax portal&apos;s AIS Utility. The JSON downloaded straight from the portal is encrypted
          and cannot be read here.
        </>
      }
      buttonLabel="Upload AIS / TIS"
      accept=".csv,.json,.txt,text/csv,application/json,text/plain"
      onPendingChange={onPendingChange}
      onFile={async (file, isCurrent) => {
        onSummaryVisibilityChange(false);
        if (/\.pdf$/i.test(file.name)) {
          throw new Error('The AIS PDF cannot be read here. Export the statement as CSV instead.');
        }
        const parsed = parseAis(await file.text());
        if (!isCurrent()) return;
        onChange((form) => applyAis(form, parsed));
        onImport(parsed);
        onSummaryVisibilityChange(true);
      }}
    >
      {((summary && showSummary) || distinctWarnings.length > 0) && (
        <ImportSummary
          lines={
            summary && showSummary
              ? [
                  { label: 'Salary', amount: summary.totals.salary },
                  { label: 'Savings interest', amount: summary.totals.savingsInterest },
                  { label: 'Deposit and other interest', amount: summary.totals.otherInterest },
                  { label: 'Dividends', amount: summary.totals.dividend },
                  { label: 'Rent (not filled in)', amount: summary.totals.rent },
                  {
                    label: 'Business receipts (not filled in)',
                    amount: summary.totals.businessReceipts,
                  },
                  {
                    label: 'Sales of securities (not filled in)',
                    amount: summary.totals.securitiesSale,
                  },
                  { label: 'Crypto sale value', amount: summary.totals.vda },
                  { label: 'Other amounts (not filled in)', amount: summary.totals.other },
                  { label: 'Tax deducted or collected', amount: summary.taxDeducted },
                ]
              : []
          }
          warnings={distinctWarnings}
        />
      )}
    </FileUploadCard>
  );
}
