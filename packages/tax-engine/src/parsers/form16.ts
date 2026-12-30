/**
 * Reads the text of a Form 16 (Part A and Part B). The PDF is turned into text in the browser, one
 * line per printed row, and never uploaded. Rows are found by the section numbers printed on the
 * notified form, so the employer's payroll software does not matter as long as the PDF has a text
 * layer; a scanned Form 16 cannot be read.
 */

export interface Form16Summary {
  /** Financial year derived from the assessment year on the form, e.g. `FY2024-25`. */
  financialYear?: string;
  /** Salary under Section 17(1). */
  salary: number;
  /** Perquisites under Section 17(2). */
  perquisites: number;
  /** Profits in lieu of salary under Section 17(3). */
  profitsInLieu: number;
  /** Sum of the three amounts above. */
  grossSalary: number;
  /** House rent allowance exempt under Section 10(13A). */
  hraExemption: number;
  deductions: {
    section80C: number;
    section80CCD1B: number;
    section80D: number;
    section80E: number;
    section80G: number;
  };
  /** Total tax deducted at source by the employer. */
  taxDeducted: number;
  warnings: string[];
}

export class Form16ParseError extends Error {}

const AMOUNT = /(?<![\d.(])-?\d[\d,]*(?:\.\d{1,2})?(?![\d(]|\.\d)/g;
/** How many following lines may hold the amounts of a wrapped row. */
const LOOKAHEAD_LINES = 3;
/** The start of another row of the form: "(a)", "2.", "(ii)". */
const NEW_ROW = /^\s*(\([a-z]{1,4}\)|\d{1,2}\.\s)/i;

function amountsAfter(text: string): number[] {
  return [...text.matchAll(AMOUNT)]
    .map((match) => Number(match[0].replace(/,/g, '')))
    .filter((value) => Number.isFinite(value));
}

/**
 * Finds the row whose label matches and returns the amounts printed after it. The label is cut off
 * first, so section numbers in it are not read as amounts.
 */
function rowAmounts(lines: string[], label: RegExp): number[] {
  for (let i = 0; i < lines.length; i += 1) {
    const match = label.exec(lines[i]);
    if (!match) continue;
    const sameLine = amountsAfter(lines[i].slice(match.index + match[0].length));
    if (sameLine.length > 0) return sameLine;
    for (let j = i + 1; j <= i + LOOKAHEAD_LINES && j < lines.length; j += 1) {
      if (NEW_ROW.test(lines[j])) break;
      const amounts = amountsAfter(lines[j]);
      if (amounts.length > 0) return amounts;
    }
  }
  return [];
}

const last = (amounts: number[]): number => Math.max(0, amounts[amounts.length - 1] ?? 0);
const largest = (amounts: number[]): number => Math.max(0, ...amounts);

/** @throws {Form16ParseError} when the text is not a readable Form 16. */
export function parseForm16Text(text: string): Form16Summary {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const salary = largest(rowAmounts(lines, /salary as per provisions contained in section\s*17\s*\(1\)/i));
  const perquisites = largest(rowAmounts(lines, /value of perquisites under section\s*17\s*\(2\)(\s*\(as per form no\.?\s*12BA[^)]*\))?/i));
  const profitsInLieu = largest(rowAmounts(lines, /profits in lieu of salary under section\s*17\s*\(3\)(\s*\(as per form no\.?\s*12BA[^)]*\))?/i));
  if (salary + perquisites + profitsInLieu === 0) {
    throw new Form16ParseError(
      'No salary under Section 17(1) was found. Choose the Form 16 PDF that includes Part B; a ' +
        'scanned copy without a text layer cannot be read.',
    );
  }

  const warnings: string[] = [];
  const assessmentYear = /assessment year\D{0,40}(20\d{2})\s*-\s*(?:20)?(\d{2})\b/i.exec(lines.join(' '));
  const startYear = assessmentYear ? Number(assessmentYear[1]) - 1 : undefined;

  // Part B prints the gross and then the deductible amount; the deductible amount comes last.
  const section80C = last(rowAmounts(lines, /total deduction under section\s*80C\s*,\s*80CCC\s*and\s*80CCD\s*\(1\)/i));
  const single80C = last(rowAmounts(lines, /under section\s*80C\b(?!\s*,)/i));
  const quarterTotal = rowAmounts(lines, /^total\s*\(rs\.?\)/i);
  const partBTax = last(rowAmounts(lines, /(net tax payable|tax payable \(17-18\))/i));
  // Part A's total row reads: amount paid, tax deducted, tax deposited.
  const taxDeducted = quarterTotal[1] ?? 0;
  if (taxDeducted === 0 && partBTax > 0) {
    warnings.push(
      'Part A (tax deducted) was not found, so the tax deducted was left blank. Take it from ' +
        'Form 26AS.',
    );
  }
  const hraExemption = last(rowAmounts(lines, /house rent allowance under section\s*10\s*\(13A\)/i));
  if (hraExemption > 0) {
    warnings.push(
      'Form 16 gives the exempt house rent allowance but not the rent, basic pay and HRA behind ' +
        'it. Split your salary in the Salary step to claim the exemption in the old regime.',
    );
  }
  const section80D = last(rowAmounts(lines, /under section\s*80D\b/i));
  if (section80D > 0) {
    warnings.push(
      'Form 16 reports one aggregate Section 80D deduction, not separate self/family and parent ' +
        'premiums. Split it into the 80D fields yourself; it was not assigned automatically.',
    );
  }

  return {
    financialYear:
      startYear !== undefined
        ? `FY${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
        : undefined,
    salary,
    perquisites,
    profitsInLieu,
    grossSalary: salary + perquisites + profitsInLieu,
    hraExemption,
    deductions: {
      section80C: section80C || single80C,
      section80CCD1B: last(rowAmounts(lines, /80CCD\s*\(1B\)/i)),
      section80D: last(rowAmounts(lines, /under section\s*80D\b/i)),
      section80E: last(rowAmounts(lines, /under section\s*80E\b/i)),
      section80G: last(rowAmounts(lines, /under section\s*80G\b/i)),
    },
    taxDeducted,
    warnings,
  };
}
