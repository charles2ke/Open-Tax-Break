import type {
  PreFilingIssue,
  RegimeComparisonResult,
  TaxBreakdown,
  TaxCalculationInput,
} from '@tax-break/tax-engine';
import { formatInr } from '../format';

interface Props {
  input: TaxCalculationInput;
  result: RegimeComparisonResult;
  issues: PreFilingIssue[];
}

const AGE_LABELS = { below60: 'Below 60', '60to80': '60 to 80', above80: 'Above 80' };
const RESIDENCY_LABELS = {
  resident: 'Resident',
  rnor: 'Not ordinarily resident',
  nonResident: 'Non-resident',
};

const ROWS: Array<[label: string, value: (breakdown: TaxBreakdown) => number]> = [
  ['Salary (before standard deduction)', (b) => b.taxableSalaryIncome],
  ['Business and trading income', (b) => b.businessIncomeAfterSetOff ?? 0],
  ['Capital gains', (b) => b.capitalGains.totalCapitalGainsIncome],
  ['Crypto gains', (b) => b.vda?.taxableGains ?? 0],
  ['Foreign income taxed in India', (b) => b.foreign?.taxableForeignIncome ?? 0],
  ['Gross total income (taxed at slab rates)', (b) => b.grossTotalIncome],
  ['Total deductions', (b) => b.totalDeductions],
  ['Taxable income', (b) => b.taxableIncome],
  ['Tax after rebate', (b) => b.taxAfterRebate],
  ['Surcharge', (b) => b.surcharge],
  ['Capital gains tax', (b) => b.capitalGains.totalCapitalGainsTax],
  ['Crypto tax', (b) => b.vda?.tax ?? 0],
  ['Cess', (b) => b.cess],
  ['Less: foreign tax credit', (b) => b.foreign?.foreignTaxCredit ?? 0],
  ['Total tax', (b) => b.totalTaxLiability],
];

/** One-page summary for a chartered accountant. Shown only on paper. */
export function PrintSummary({ input, result, issues }: Props) {
  const taxPaid = input.taxAlreadyPaid ?? 0;
  const balance = result[result.recommendedRegime].totalTaxLiability - taxPaid;
  const carryForward = result[result.recommendedRegime].losses?.carryForward ?? [];
  return (
    <div className="hidden text-xs text-black print:block">
      <h1 className="text-lg font-bold">Tax Break: income tax estimate {input.assessmentYear}</h1>
      <p className="mt-1">
        {input.taxpayerType === 'huf' ? 'Hindu Undivided Family' : 'Individual'} ·{' '}
        {AGE_LABELS[input.ageCategory]} · {RESIDENCY_LABELS[input.residency ?? 'resident']} · Printed{' '}
        {new Date().toLocaleDateString('en-IN')}
      </p>
      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="border-b border-black text-left">
            <th className="py-1">Particulars</th>
            <th className="py-1 text-right">Old regime</th>
            <th className="py-1 text-right">New regime</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.filter(([, value]) => value(result.old) !== 0 || value(result.new) !== 0).map(
            ([label, value]) => (
              <tr key={label} className="border-b border-slate-300">
                <td className="py-0.5">{label}</td>
                <td className="py-0.5 text-right">{formatInr(value(result.old))}</td>
                <td className="py-0.5 text-right">{formatInr(value(result.new))}</td>
              </tr>
            ),
          )}
        </tbody>
      </table>
      <p className="mt-3 font-semibold">
        Recommended: {result.recommendedRegime} regime, saving {formatInr(result.savings)}. Tax
        already paid {formatInr(taxPaid)}; {balance >= 0 ? 'balance payable' : 'refund due'}{' '}
        {formatInr(Math.abs(balance))} before interest.
      </p>
      {carryForward.length > 0 && (
        <p className="mt-2">
          Losses to carry forward:{' '}
          {carryForward
            .map((loss) => `${loss.incurredIn} ${loss.kind} ${formatInr(loss.amount)}`)
            .join('; ')}
        </p>
      )}
      {issues.length > 0 && (
        <>
          <h2 className="mt-3 font-semibold">Points to check</h2>
          <ul className="list-disc pl-4">
            {issues.map((issue) => (
              <li key={issue.id}>{issue.message}</li>
            ))}
          </ul>
        </>
      )}
      <p className="mt-3">
        For informational and estimation purposes only. Not a substitute for professional tax advice
        or official e-filing.
      </p>
    </div>
  );
}
