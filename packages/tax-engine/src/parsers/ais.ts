/**
 * Parser for the Annual Information Statement (AIS) and Taxpayer Information Summary (TIS).
 *
 * The statement is read in the browser and never uploaded. Two inputs are accepted: a CSV export,
 * and the JSON the income-tax portal's AIS utility holds once it has been decrypted. The portal's
 * own JSON download is encrypted and has to be opened in that utility first. No public schema
 * exists for either, so the parser looks for recognisable column and key names rather than fixed
 * positions, and reports what it could not read.
 */

import { normaliseHeader, splitCsvLine, toNumber } from './delimited';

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
}

export interface AisSummary {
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
  taxDeducted: number;
}

/** First match wins, so specific descriptions come before general ones. */
const CATEGORY_PATTERNS: Array<[AisCategory | 'ignore', RegExp]> = [
  ['ignore', /\bpurchase\b|cash (deposit|withdrawal)|remittance|\bpaid by\b/i],
  ['vda', /virtual digital|crypto|\bvda\b|194-?s\b/i],
  ['savingsInterest', /interest.*saving|saving.*interest/i],
  ['otherInterest', /interest|194-?a\b/i],
  ['dividend', /dividend|194-?k\b/i],
  ['salary', /salary|\b192\b/i],
  ['rent', /\brent\b|194-?i\b/i],
  ['securitiesSale', /sale of (securit|share|unit|listed|equity|mutual)|redemption/i],
  ['businessReceipts', /business|profession|contract|commission|gst|194-?[chjo]\b|194-?j[ab]\b/i],
];

type Field = 'description' | 'source' | 'section' | 'amount' | 'tax';

const FIELD_PATTERNS: Array<[Field, RegExp]> = [
  ['tax', /\b(tds|tcs)\b.*|tax (deducted|collected)/],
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

/** Builds a record from named values, or returns undefined when the row carries no amount. */
function toRecord(
  entries: Array<[string, string]>,
): AisRecord | IgnoredAisRecord | undefined {
  const text: Partial<Record<Field, string>> = {};
  let amount: { value: number; rank: number } | undefined;
  let taxDeducted = 0;
  for (const [name, value] of entries) {
    const field = fieldOf(name);
    if (!field || !value) continue;
    if (field === 'amount') {
      const parsed = toNumber(value);
      const rank = amountRank(name);
      if (parsed !== undefined && (!amount || rank < amount.rank)) amount = { value: parsed, rank };
    } else if (field === 'tax') {
      taxDeducted = toNumber(value) ?? taxDeducted;
    } else if (text[field] === undefined) {
      text[field] = value;
    }
  }
  if (!amount || (!text.description && !text.section)) return undefined;

  const description = [text.description, text.section].filter(Boolean).join(' ');
  const category = CATEGORY_PATTERNS.find(([, pattern]) => pattern.test(description))?.[0];
  if (category === 'ignore') {
    return { ignored: true, taxDeducted };
  }
  return {
    category: category ?? 'other',
    description,
    source: text.source ?? '',
    amount: amount.value,
    taxDeducted,
  };
}

/** Splits camelCase and snake_case JSON keys into the words the column patterns expect. */
function normaliseKey(key: string): string {
  return normaliseHeader(key.replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

function readJson(contents: string): Array<AisRecord | IgnoredAisRecord> {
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
      found.push(record);
      return;
    }
    entries.forEach(([, value]) => visit(value));
  };
  visit(root);
  return found;
}

function readCsv(contents: string): Array<AisRecord | IgnoredAisRecord> {
  const found: Array<AisRecord | IgnoredAisRecord> = [];
  let headers: string[] | undefined;
  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = splitCsvLine(line);
    const names = cells.map(normaliseHeader);
    const fields = new Set(names.map(fieldOf));
    const isHeader =
      fields.has('amount') &&
      (fields.has('description') || fields.has('section')) &&
      cells.every((value) => toNumber(value) === undefined);
    // Each part of the statement can repeat its own header row.
    if (isHeader) {
      headers = names;
      continue;
    }
    if (!headers) continue;
    const record = toRecord(headers.map((name, index) => [name, cells[index] ?? '']));
    if (record) found.push(record);
  }
  return found;
}

/**
 * Reads an AIS or TIS export into totals that can pre-fill a return and be reconciled with it.
 *
 * @throws {AisParseError} when the file has no recognisable rows.
 */
export function parseAis(contents: string): AisSummary {
  const trimmed = contents.replace(/^\uFEFF/, '').trim();
  const rows = /^[[{]/.test(trimmed) ? readJson(trimmed) : readCsv(trimmed);
  if (rows.length === 0) {
    throw new AisParseError(
      'No AIS or TIS rows were found. Export the statement from the AIS Utility as CSV and choose ' +
        'that file.',
    );
  }

  const warnings: string[] = [];
  const ignored = rows.filter((row) => 'ignored' in row).length;
  if (ignored > 0) {
    warnings.push(
      `${ignored} row${ignored === 1 ? '' : 's'} (such as purchases, deposits and remittances) ` +
        'are not income and were left out.',
    );
  }

  // The same payment is often reported twice: once with the TDS and once by the payer (SFT).
  const records: AisRecord[] = [];
  let ignoredTaxDeducted = 0;
  let duplicates = 0;
  for (const row of rows) {
    if ('ignored' in row) {
      ignoredTaxDeducted += row.taxDeducted;
      continue;
    }
    const twin = row.source
      ? records.find(
          (entry) =>
            entry.category === row.category &&
            entry.source.toLowerCase() === row.source.toLowerCase() &&
            entry.amount === row.amount &&
            entry.description !== row.description,
        )
      : undefined;
    if (twin) {
      twin.taxDeducted = Math.max(twin.taxDeducted, row.taxDeducted);
      duplicates += 1;
    } else {
      records.push(row);
    }
  }
  if (duplicates > 0) {
    warnings.push(
      `${duplicates} amount${duplicates === 1 ? '' : 's'} reported twice by the same source ` +
        'were counted once. Check them against the statement.',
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
    if (record.category === 'vda') vdaTaxDeducted += record.taxDeducted;
  }
  return { records, totals, taxDeducted, vdaTaxDeducted, warnings };
}
