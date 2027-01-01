/**
 * Parser for the Annual Information Statement (AIS) and Taxpayer Information Summary (TIS).
 *
 * The statement is read in the browser and never uploaded. Two inputs are accepted: a CSV export,
 * and the JSON the income-tax portal's AIS utility holds once it has been decrypted. The portal's
 * own JSON download is encrypted and has to be opened in that utility first. No public schema
 * exists for either, so the parser looks for recognisable column and key names rather than fixed
 * positions, and reports what it could not read.
 */

import { detectDelimiter, isTaxDateHeader, normaliseHeader, splitCsvLine, toNumber } from './delimited';

export type AisCategory =
  | 'salary'
  | 'savingsInterest'
  | 'otherInterest'
  | 'dividend'
  | 'rent'
  | 'businessReceipts'
  | 'securitiesSale'
  | 'vda'
  | 'other';

export interface AisRecord {
  category: AisCategory;
  description: string;
  /** Employer, bank or other reporting entity. */
  source: string;
  amount: number;
  taxDeducted: number;
  /** TDS component of `taxDeducted`; TCS, when present, remains in the aggregate only. */
  tdsDeducted?: number;
}

export interface AisSummary {
  /** Financial year declared by the statement, e.g. `FY2025-26`. */
  financialYear?: string;
  records: AisRecord[];
  totals: Record<AisCategory, number>;
  /** TDS and TCS reported across all records. */
  taxDeducted: number;
  /** TDS under Section 194S on crypto sales, included in `taxDeducted`. */
  vdaTaxDeducted: number;
  warnings: string[];
}

export class AisParseError extends Error {}

interface IgnoredAisRecord {
  ignored: true;
  description: string;
  source: string;
  amount: number;
  taxDeducted: number;
  tdsDeducted?: number;
}

/** First match wins, so specific descriptions come before general ones. */
const CATEGORY_PATTERNS: Array<[AisCategory | 'ignore', RegExp]> = [
  ['ignore', /\bpurchase\b|cash (deposit|withdrawal)|remittance|\bpaid by (?:the )?(?:taxpayer|assessee)\b/i],
  ['vda', /virtual digital|crypto|\bvda\b|194-?s\b/i],
  ['savingsInterest', /interest.*saving|saving.*interest/i],
  ['otherInterest', /interest|194-?a\b/i],
  ['dividend', /dividend|194-?k\b/i],
  ['salary', /salary|\b192\b/i],
  ['rent', /\brent\b|194-?i\b/i],
  ['securitiesSale', /sale of (securit|share|unit|listed|equity|mutual)|redemption/i],
  ['businessReceipts', /business|profession|contract|commission|gst|194-?[chjo]\b|194-?j[ab]\b/i],
];

type Field = 'description' | 'source' | 'section' | 'amount' | 'tds' | 'tcs';

const FIELD_PATTERNS: Array<[Field, RegExp]> = [
  ['tds', /\btds\b.*|tax deducted/],
  ['tcs', /\btcs\b.*|tax collected/],
  ['source', /information source|\bsource\b|deductor|reporting entity|\bpayer\b/],
  ['section', /\bsection\b|information code/],
  ['description', /description|information category|\bcategory\b|nature of/],
  ['amount', /amount|value/],
];

/** When several amounts are given, the value the taxpayer or the department settled on wins. */
const AMOUNT_PRIORITY = [/accepted|confirmed/, /processed|derived/, /reported/];

function amountRank(name: string): number {
  const rank = AMOUNT_PRIORITY.findIndex((pattern) => pattern.test(name));
  return rank === -1 ? AMOUNT_PRIORITY.length : rank;
}

function fieldOf(name: string): Field | undefined {
  return FIELD_PATTERNS.find(([, pattern]) => pattern.test(name))?.[0];
}

interface TaxAmounts {
  tds?: number;
  tcs?: number;
}

const TAX_RATE_METADATA = /\b(?:rate|percentage|percent|pct)\b/i;
const TAX_NON_AMOUNT_FIELD =
  /^(?:tds|tcs|tax)(?: (?:deducted|collected))? (?:code|date|status|reference|number|section|year|period|type|count|flag)$/i;

function readTaxAmounts(entries: Array<[string, string]>): TaxAmounts {
  const amounts: TaxAmounts = {};
  for (const [name, value] of entries) {
    if (
      !value ||
      TAX_RATE_METADATA.test(name) ||
      TAX_NON_AMOUNT_FIELD.test(name) ||
      isTaxDateHeader(name)
    ) continue;
    const field = fieldOf(name);
    if (field === 'tds') amounts.tds = toNumber(value) ?? amounts.tds;
    if (field === 'tcs') amounts.tcs = toNumber(value) ?? amounts.tcs;
  }
  return amounts;
}

/**
 * JSON summary nodes may omit their own tax totals while keeping them on nested detail rows.
 * A total on a node takes precedence over that tax type's nested values.
 */
function jsonTaxAmounts(node: unknown): TaxAmounts {
  if (Array.isArray(node)) {
    const nested = node.map(jsonTaxAmounts);
    return {
      tds: nested.reduce((total, amounts) => total + (amounts.tds ?? 0), 0),
      tcs: nested.reduce((total, amounts) => total + (amounts.tcs ?? 0), 0),
    };
  }
  if (typeof node !== 'object' || node === null) return {};

  const entries = Object.entries(node);
  const own = readTaxAmounts(
    entries
      .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
      .map(([key, value]) => [normaliseKey(key), String(value)]),
  );
  const nested = entries
    .filter(([, value]) => typeof value === 'object' && value !== null)
    .map(([, value]) => jsonTaxAmounts(value));
  return {
    tds:
      own.tds ??
      nested.reduce((total, amounts) => total + (amounts.tds ?? 0), 0),
    tcs:
      own.tcs ??
      nested.reduce((total, amounts) => total + (amounts.tcs ?? 0), 0),
  };
}

/** Builds a record from named values, or returns undefined when the row carries no amount. */
function toRecord(
  entries: Array<[string, string]>,
): AisRecord | IgnoredAisRecord | undefined {
  const text: Partial<Record<Field, string>> = {};
  let amount: { value: number; rank: number } | undefined;
  for (const [name, value] of entries) {
    const field = fieldOf(name);
    if (!field || !value) continue;
    if (field === 'amount') {
      const parsed = toNumber(value);
      const rank = amountRank(name);
      if (parsed !== undefined && (!amount || rank < amount.rank)) amount = { value: parsed, rank };
    } else if (text[field] === undefined) {
      text[field] = value;
    }
  }
  if (!amount || (!text.description && !text.section)) return undefined;

  const { tds = 0, tcs = 0 } = readTaxAmounts(entries);
  const taxDeducted = tds + tcs;
  const description = [text.description, text.section].filter(Boolean).join(' ');
  const category = CATEGORY_PATTERNS.find(([, pattern]) => pattern.test(description))?.[0];
  if (category === 'ignore') {
    return {
      ignored: true,
      description,
      source: text.source ?? '',
      amount: amount.value,
      taxDeducted,
      tdsDeducted: tds,
    };
  }
  return {
    category: category ?? 'other',
    description,
    source: text.source ?? '',
    amount: amount.value,
    taxDeducted,
    tdsDeducted: tds,
  };
}

/** Splits camelCase and snake_case JSON keys into the words the column patterns expect. */
function normaliseKey(key: string): string {
  return normaliseHeader(key.replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

function statementYear(name: string, value: string): string | undefined {
  const field = normaliseHeader(name);
  const kind =
    field === 'financial year' || field === 'fy'
      ? 'financial'
      : field === 'assessment year' || field === 'ay'
        ? 'assessment'
        : undefined;
  if (!kind) return undefined;
  const match = /^(?:(FY|AY)\s*)?(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})$/i.exec(value.trim());
  if (!match || (match[1] && match[1].toUpperCase() !== (kind === 'financial' ? 'FY' : 'AY'))) {
    return undefined;
  }
  const firstYear = Number(match[2]);
  const secondYear = Number(match[3].length === 2 ? `${match[2].slice(0, 2)}${match[3]}` : match[3]);
  if (secondYear !== firstYear + 1) return undefined;
  const startYear = kind === 'assessment' ? firstYear - 1 : firstYear;
  return `FY${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function readJson(contents: string): {
  rows: Array<AisRecord | IgnoredAisRecord>;
  financialYears: string[];
} {
  let root: unknown;
  try {
    root = JSON.parse(contents);
  } catch {
    throw new AisParseError(
      'This AIS JSON could not be read. The file downloaded from the portal is encrypted: open it ' +
        'in the AIS Utility and export it as CSV first.',
    );
  }
  const found: Array<AisRecord | IgnoredAisRecord> = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    const entries = Object.entries(node);
    const record = toRecord(
      entries
        .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
        .map(([key, value]) => [normaliseKey(key), String(value)]),
    );
    if (record) {
      // The nested rows of a summarised record repeat its amount.
      const { tds = 0, tcs = 0 } = jsonTaxAmounts(node);
      found.push({ ...record, tdsDeducted: tds, taxDeducted: tds + tcs });
      return;
    }
    entries.forEach(([, value]) => visit(value));
  };
  visit(root);

  const financialYears = new Set<string>();
  const findYears = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(findYears);
    } else if (typeof node === 'object' && node !== null) {
      for (const [key, value] of Object.entries(node)) {
        if (typeof value === 'string' || typeof value === 'number') {
          const year = statementYear(normaliseKey(key), String(value));
          if (year) financialYears.add(year);
        } else {
          findYears(value);
        }
      }
    }
  };
  findYears(root);
  return { rows: found, financialYears: [...financialYears].sort() };
}

function readCsv(contents: string): {
  rows: Array<AisRecord | IgnoredAisRecord>;
  financialYears: string[];
} {
  const found: Array<AisRecord | IgnoredAisRecord> = [];
  let headers: string[] | undefined;
  let delimiter: string | undefined;
  let yearColumn = -1;
  const financialYears = new Set<string>();
  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const ownDelimiter = detectDelimiter(line);
    const cells = splitCsvLine(line, ownDelimiter);
    const names = cells.map(normaliseHeader);
    const fields = new Set(names.map(fieldOf));
    const isHeader =
      fields.has('amount') &&
      (fields.has('description') || fields.has('section')) &&
      cells.every((value) => toNumber(value) === undefined);
    // Each part of the statement can repeat its own header row.
    if (isHeader) {
      headers = names;
      delimiter = ownDelimiter;
      yearColumn = headers.findIndex((name) =>
        ['financial year', 'fy', 'assessment year', 'ay'].includes(name),
      );
      continue;
    }
    if (!headers) {
      for (let index = 0; index + 1 < names.length; index += 1) {
        const year = statementYear(names[index], cells[index + 1]);
        if (year) financialYears.add(year);
      }
      continue;
    }
    const row = splitCsvLine(line, delimiter);
    if (yearColumn >= 0 && row[yearColumn]) {
      const year = statementYear(headers[yearColumn], row[yearColumn]);
      if (year) financialYears.add(year);
    }
    const record = toRecord(headers.map((name, index) => [name, row[index] ?? '']));
    if (record) found.push(record);
  }
  return { rows: found, financialYears: [...financialYears].sort() };
}

/**
 * Reads an AIS or TIS export into totals that can pre-fill a return and be reconciled with it.
 *
 * @throws {AisParseError} when the file has no recognisable rows.
 */
export function parseAis(contents: string): AisSummary {
  const trimmed = contents.replace(/^\uFEFF/, '').trim();
  const parsed = /^[[{]/.test(trimmed) ? readJson(trimmed) : readCsv(trimmed);
  const { rows, financialYears } = parsed;
  const financialYear = financialYears.length === 1 ? financialYears[0] : undefined;
  if (rows.length === 0) {
    throw new AisParseError(
      'No AIS or TIS rows were found. Export the statement from the AIS Utility as CSV and choose ' +
        'that file.',
    );
  }

  const warnings: string[] = [];
  if (financialYears.length > 1) {
    warnings.push(
      `The AIS contains conflicting financial years (${financialYears.join(', ')}); no year was selected. Check the statement before relying on year-specific totals.`,
    );
  }
  const ignored = rows.filter((row) => 'ignored' in row).length;
  if (ignored > 0) {
    warnings.push(
      `${ignored} row${ignored === 1 ? '' : 's'} (such as purchases, deposits and remittances) ` +
        'are not income and were left out.',
    );
  }

  // Matching row details can flag a possible duplicate, but without a transaction identifier they
  // are not enough to safely discard either row.
  const records: AisRecord[] = [];
  let ignoredTaxDeducted = 0;
  let duplicateCandidates = 0;
  const seenRows = new Set<string>();
  for (const row of rows) {
    const source = row.source.trim().toLowerCase();
    const identity = JSON.stringify([
      'ignored' in row ? 'ignore' : row.category,
      source,
      row.amount,
      source ? undefined : row.description.trim().toLowerCase(),
    ]);
    if (seenRows.has(identity)) {
      duplicateCandidates += 1;
    } else {
      seenRows.add(identity);
    }
    if ('ignored' in row) {
      ignoredTaxDeducted += row.taxDeducted;
      continue;
    }
    records.push(row);
  }
  if (duplicateCandidates > 0) {
    warnings.push(
      `${duplicateCandidates} row${duplicateCandidates === 1 ? '' : 's'} matched another row's ` +
        'category, source and amount (descriptions may differ). All rows were kept; check the statement ' +
        'to confirm whether each represents a separate transaction.',
    );
  }

  const totals: Record<AisCategory, number> = {
    salary: 0,
    savingsInterest: 0,
    otherInterest: 0,
    dividend: 0,
    rent: 0,
    businessReceipts: 0,
    securitiesSale: 0,
    vda: 0,
    other: 0,
  };
  let taxDeducted = ignoredTaxDeducted;
  let vdaTaxDeducted = 0;
  for (const record of records) {
    totals[record.category] += record.amount;
    taxDeducted += record.taxDeducted;
    if (record.category === 'vda') vdaTaxDeducted += record.tdsDeducted ?? 0;
  }
  return { financialYear, records, totals, taxDeducted, vdaTaxDeducted, warnings };
}
