import { CapitalGainsInput } from '../types';
import { detectDelimiter, isTaxDateHeader, normaliseHeader, splitCsvLine, toNumber } from './delimited';

/**
 * Parser for the capital gains / realised profit-and-loss statements that brokers hand out at the
 * end of the year:
 *
 * - India: the "tradewise" capital gains CSV exported by Zerodha Console, ICICI Direct, HDFC
 *   Securities and similar brokers, with one row per closed position (symbol, ISIN, buy and sell
 *   dates and values, realised P&L).
 * - United States: the consolidated Form 1099-B CSV exported by brokers such as Fidelity,
 *   Schwab and Robinhood, with one row per disposal (description, date acquired, date sold,
 *   proceeds, cost basis, short/long term).
 *
 * The statements are plain CSV files, so they are parsed in the browser and never leave the
 * user's device, exactly like the Form 26AS import. The parser is header-driven and tolerant:
 * any preamble rows before the header are skipped and unrecognised columns are ignored.
 */

/** Identifier of a registered statement format, e.g. `india-broker` or `us-1099b`. */
export type CapitalGainsStatementFormat = string;

/** Whether a disposal is taxed as a short-term or long-term capital gain. */
export type CapitalGainsTerm = 'short' | 'long';

/**
 * How the disposal is taxed: listed equity (Sections 111A/112A), any other capital asset, or - for
 * Indian statements - F&O and intraday trades (business income) and crypto (Section 115BBH).
 */
export type CapitalGainsAssetClass = 'equity' | 'other' | 'fno' | 'intraday' | 'vda';

export interface CapitalGainsTrade {
  /** Symbol or security description as printed in the statement. */
  security: string;
  quantity?: number;
  /** Purchase date in ISO (YYYY-MM-DD) form, when the statement provides one. */
  buyDate?: string;
  /** Sale date in ISO (YYYY-MM-DD) form, when the statement provides one. */
  sellDate?: string;
  /** Sale proceeds, net of charges when the statement reports them net. */
  proceeds: number;
  /** Whether the statement reported proceeds for this trade. */
  proceedsReported?: boolean;
  /** Whether proceeds are explicitly identified as gross sale consideration. */
  grossProceedsReported?: boolean;
  /** Purchase cost (base cost plus acquisition charges) of the units sold. */
  cost: number;
  /** Whether the statement explicitly identified the cost as acquisition cost. */
  acquisitionCostReported?: boolean;
  /** Realised gain (negative for a loss). */
  gain: number;
  /** The VDA gain could not be calculated from gross proceeds and acquisition cost. */
  gainNeedsManualReview?: boolean;
  term: CapitalGainsTerm;
  assetClass: CapitalGainsAssetClass;
  /** Tax deducted at source on the sale, when the statement reports it. */
  tds?: number;
}

/** Realised gains bucketed the way the Indian capital gains form fields expect them. */
export interface IndiaCapitalGainsTotals {
  /** Section 111A - STCG on listed equity and equity-oriented mutual funds. */
  equitySTCG: number;
  /** Section 112A - LTCG on listed equity and equity-oriented mutual funds. */
  equityLTCG: number;
  /** STCG on other assets (debt funds, unlisted shares, property). */
  otherSTCG: number;
  /** Section 112 - LTCG on other assets. */
  otherLTCG: number;
}

/** Realised gains bucketed the way the US capital gains fields expect them. */
export interface UsCapitalGainsTotals {
  shortTermGains: number;
  longTermGains: number;
}

export interface CapitalGainsStatementSummary {
  format: CapitalGainsStatementFormat;
  /** Currency the amounts are denominated in, inferred from the statement format. */
  currency: 'INR' | 'USD';
  trades: CapitalGainsTrade[];
  india: IndiaCapitalGainsTotals;
  us: UsCapitalGainsTotals;
  /** Net Indian trading results, taxed as business income rather than capital gains. */
  trading: { fno: number; intraday: number };
  /** Indian crypto disposals. Gains and losses are kept apart because they cannot be netted. */
  vda: { gains: number; losses: number; saleConsideration: number; tdsDeducted: number };
  /** Rows that could not be read, or assumptions the parser had to make. */
  warnings: string[];
}

export class CapitalGainsStatementError extends Error {}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Listed equity and equity mutual funds become long-term after 12 months in India and the US. */
const EQUITY_LONG_TERM_DAYS = 365;
/** Other Indian capital assets (property, unlisted shares) become long-term after 24 months. */
const OTHER_LONG_TERM_DAYS = 730;

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parses the date formats brokers use. Indian statements write day first (15-04-2024,
 * 15-Apr-2024); US statements write month first (04/15/2024). ISO dates are accepted from both.
 */
function toIsoDate(cell: string | undefined, dayFirst: boolean): string | undefined {
  if (!cell) return undefined;
  const value = cell.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const named = /^(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s](\d{2,4})$/.exec(value);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (!month) return undefined;
    return format(Number(named[1]), month, Number(named[3]));
  }

  const numeric = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(value);
  if (numeric) {
    const first = Number(numeric[1]);
    const second = Number(numeric[2]);
    // A value above 12 can only be the day, whichever convention the broker used.
    const day = dayFirst || first > 12 ? first : second;
    const month = dayFirst || first > 12 ? second : first;
    if (month < 1 || month > 12) return undefined;
    return format(day, month, Number(numeric[3]));
  }
  return undefined;

  function format(day: number, month: number, year: number): string | undefined {
    const fullYear = year < 100 ? 2000 + year : year;
    if (day < 1 || day > 31) return undefined;
    return `${fullYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
}

function holdingDays(buyDate: string | undefined, sellDate: string | undefined): number | undefined {
  if (!buyDate || !sellDate) return undefined;
  const from = Date.parse(`${buyDate}T00:00:00Z`);
  const to = Date.parse(`${sellDate}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return undefined;
  return Math.round((to - from) / DAY_MS);
}

interface ColumnMap {
  security?: number;
  quantity?: number;
  buyDate?: number;
  sellDate?: number;
  grossProceeds?: number;
  acquisitionCost?: number;
  proceeds?: number;
  cost?: number;
  gain?: number;
  term?: number;
  assetType?: number;
  tds?: number;
}

/** Statement column and the pattern its normalised (lower-case, no punctuation) header matches. */
export type CapitalGainsColumnPattern = [keyof ColumnMap, RegExp];

/** A statement layout the importer can read. */
export interface CapitalGainsFormatDefinition {
  id: CapitalGainsStatementFormat;
  label: string;
  currency: 'INR' | 'USD';
  /** Whether numeric dates are written day first (15-04-2024). */
  dayFirst: boolean;
  /** Whether the normalised header row belongs to this layout. */
  detect: (headers: string[]) => boolean;
  /** Column names specific to this layout, tried before the common ones. */
  columns?: CapitalGainsColumnPattern[];
  /** Asset class of rows that do not say otherwise. Defaults to listed equity. */
  defaultAssetClass?: CapitalGainsAssetClass;
}

const COLUMN_PATTERNS: CapitalGainsColumnPattern[] = [
  ['security', /^(symbol|scrip|security|stock name|description|name of (the )?(security|share|fund)|instrument)$/],
  ['quantity', /^(quantity|qty|quantity sold|units|shares|no of shares)$/],
  ['buyDate', /(buy|purchase|acquisition|acquired|entry).*(date)|^date (acquired|of (purchase|acquisition))$/],
  ['sellDate', /(sell|sale|sold|disposal|exit).*(date)|^date (sold|of (sale|disposal))$/],
  ['proceeds', /^(sell value|sale value|sale consideration|sales? proceeds|proceeds|gross proceeds|gross sale proceeds|gross sale consideration|gross consideration|gross sale value|total proceeds|sale amount)$/],
  ['cost', /^(buy value|purchase value|cost|cost basis|cost or other basis|acquisition cost|total cost|buy amount)$/],
  ['gain', /(realized|realised).*(p l|profit|gain)|^(profit|gain|gain loss|net gain|capital gain)$/],
  ['term', /^(term|type|gain type|holding period|period of holding|short long|term of gain)$/],
  ['assetType', /^(asset type|instrument type|security type|segment|category|asset class)$/],
  ['tds', /\btds\b|tax deducted/],
];

const VDA_AMOUNT_PATTERNS: CapitalGainsColumnPattern[] = [
  ['grossProceeds', /^(gross proceeds|gross sale proceeds|gross sale consideration|gross consideration|gross sale value|sale consideration)$/],
  ['acquisitionCost', /^(acquisition cost|cost of acquisition|purchase cost|buy cost|cost basis|cost or other basis)$/],
  ['acquisitionCost', /^(buy value|purchase value)$/],
];

function mapColumns(headers: string[], patterns: CapitalGainsColumnPattern[]): ColumnMap {
  const map: ColumnMap = {};
  const used = new Set<number>();
  for (const [field, pattern] of patterns) {
    if (map[field] === undefined) {
      const index = headers.findIndex((header, i) =>
        !used.has(i) &&
        !(field === 'tds' &&
          (/\b(rate|percentage|percent|pct)\b/.test(header) || isTaxDateHeader(header))) &&
        pattern.test(header),
      );
      if (index !== -1) {
        map[field] = index;
        used.add(index);
      }
    }
  }
  return map;
}

const hasHeader = (pattern: RegExp) => (headers: string[]) =>
  headers.some((header) => pattern.test(header));

/** Known layouts, most specific first; `india-broker` accepts any remaining statement. */
const FORMATS: CapitalGainsFormatDefinition[] = [
  {
    id: 'india-crypto',
    label: 'Indian crypto exchange (VDA)',
    currency: 'INR',
    dayFirst: true,
    detect: hasHeader(/\b(crypto|cryptocurrency|coin|token|vda|virtual digital asset)\b/),
    columns: [
      ['security', /^(crypto|cryptocurrency|coin|token|vda|virtual digital asset)( (name|pair|symbol|asset))?$/],
    ],
    defaultAssetClass: 'vda',
  },
  {
    id: 'us-1099b',
    label: 'US Form 1099-B',
    currency: 'USD',
    dayFirst: false,
    detect: (headers) =>
      headers.some((header) => /cost or other basis|date acquired|date sold|wash sale/.test(header)) &&
      headers.some((header) => /\bproceeds\b/.test(header)),
  },
  {
    id: 'india-fno',
    label: 'Indian futures and options P&L',
    currency: 'INR',
    dayFirst: true,
    detect: hasHeader(/\b(expiry|strike|contract|contracts|futures|options)\b/),
    columns: [['security', /^(contract|contract name|contract description|instrument name)$/]],
    defaultAssetClass: 'fno',
  },
  {
    id: 'india-mutual-fund',
    label: 'Indian mutual fund registrar',
    currency: 'INR',
    dayFirst: true,
    detect: hasHeader(/\b(scheme|folio|redemption)\b/),
    columns: [
      ['security', /^(scheme|scheme name|fund name)$/],
      ['sellDate', /^(redemption date|date of redemption)$/],
      ['proceeds', /^(redemption (amount|value)|sale amount)$/],
      ['cost', /^(cost of acquisition|purchase amount|cost value)$/],
    ],
  },
  {
    id: 'india-broker',
    label: 'Indian tradewise capital gains',
    currency: 'INR',
    dayFirst: true,
    detect: () => true,
  },
];

/** Lists the statement layouts that can be imported. */
export function listCapitalGainsFormats(): Array<{ id: string; label: string }> {
  return FORMATS.map(({ id, label }) => ({ id, label }));
}

/** Adds a statement layout, tried before the built-in ones. */
export function registerCapitalGainsFormat(definition: CapitalGainsFormatDefinition): void {
  if (FORMATS.some((format) => format.id === definition.id)) {
    throw new CapitalGainsStatementError(`Format "${definition.id}" is already registered.`);
  }
  FORMATS.unshift(definition);
}

function cell(row: string[], index: number | undefined): string | undefined {
  return index === undefined ? undefined : row[index];
}

function classifyTerm(
  row: string[],
  columns: ColumnMap,
  buyDate: string | undefined,
  sellDate: string | undefined,
  assetClass: CapitalGainsAssetClass,
): CapitalGainsTerm | undefined {
  const declared = cell(row, columns.term)?.toLowerCase() ?? '';
  if (/\blong\b|ltcg|^l$/.test(declared)) return 'long';
  if (/\bshort\b|stcg|^s$/.test(declared)) return 'short';

  const days = holdingDays(buyDate, sellDate);
  if (days === undefined) return undefined;
  const threshold = assetClass === 'equity' ? EQUITY_LONG_TERM_DAYS : OTHER_LONG_TERM_DAYS;
  return days > threshold ? 'long' : 'short';
}

function classifyAsset(
  row: string[],
  columns: ColumnMap,
  format: CapitalGainsFormatDefinition,
  boughtAndSoldSameDay: boolean,
): CapitalGainsAssetClass {
  const type = `${cell(row, columns.assetType) ?? ''} ${cell(row, columns.term) ?? ''}`.toLowerCase();
  if (format.currency === 'INR') {
    if (/crypto|virtual digital|\bvda\b/.test(type)) return 'vda';
    if (/intraday|speculative/.test(type) && !/non[ -]?speculative/.test(type)) return 'intraday';
    if (/f\s?&\s?o|\bfno\b|futures|options|derivative|non[ -]?speculative/.test(type)) return 'fno';
  }
  if (format.defaultAssetClass) {
    if (/debt|bond|gilt|liquid|gold|property|land|unlisted|reit|invit|\bother\b/.test(type)) {
      return 'other';
    }
    if (/\bequity\b/.test(type)) return 'equity';
    return format.defaultAssetClass;
  }

  if (/debt|bond|gilt|liquid|gold|property|land|unlisted|reit|invit|\bother\b/.test(type)) {
    return 'other';
  }
  if (/\bequity\b.*\bdelivery\b|\bdelivery\b.*\bequity\b/.test(type)) return 'equity';
  const declared = `${type} ${cell(row, columns.security) ?? ''}`.toLowerCase();
  if (/debt|bond|gilt|liquid|gold|property|land|unlisted|reit|invit/.test(declared)) return 'other';
  // Without an explicit delivery classification, same-day broker trades are assumed speculative.
  return format.id === 'india-broker' && boughtAndSoldSameDay ? 'intraday' : 'equity';
}

/**
 * Parses a broker capital gains statement (Indian tradewise CSV or US Form 1099-B CSV) into
 * realised gain totals that can pre-fill the capital gains fields of the tax form.
 *
 * @throws {CapitalGainsStatementError} when no recognisable header row is present.
 */
export function parseCapitalGainsStatement(contents: string): CapitalGainsStatementSummary {
  const lines = contents.split(/\r?\n/).filter((line) => line.trim().length > 0);

  let columns: ColumnMap | undefined;
  let headerIndex = -1;
  let format = FORMATS[FORMATS.length - 1];

  for (let i = 0; i < lines.length; i += 1) {
    const headers = splitCsvLine(lines[i]).map(normaliseHeader);
    const candidateFormat = FORMATS.find((entry) => entry.detect(headers)) ?? format;
    const candidate = mapColumns(headers, [...(candidateFormat.columns ?? []), ...COLUMN_PATTERNS]);
    const vdaAmountColumns = mapColumns(headers, VDA_AMOUNT_PATTERNS);
    candidate.grossProceeds = vdaAmountColumns.grossProceeds;
    candidate.acquisitionCost = vdaAmountColumns.acquisitionCost;
    const hasAmounts =
      (candidate.proceeds !== undefined && candidate.cost !== undefined) ||
      (candidate.grossProceeds !== undefined && candidate.acquisitionCost !== undefined) ||
      candidate.gain !== undefined;
    const hasVdaActivityColumns =
      candidateFormat.defaultAssetClass === 'vda' &&
      (candidate.grossProceeds !== undefined ||
        candidate.proceeds !== undefined ||
        candidate.acquisitionCost !== undefined ||
        candidate.cost !== undefined ||
        candidate.quantity !== undefined ||
        candidate.buyDate !== undefined ||
        candidate.sellDate !== undefined ||
        candidate.tds !== undefined);
    if (candidate.security !== undefined && (hasAmounts || hasVdaActivityColumns)) {
      columns = candidate;
      headerIndex = i;
      format = candidateFormat;
      break;
    }
  }

  if (!columns) {
    throw new CapitalGainsStatementError(
      'No capital gains rows were found. Export the tradewise capital gains statement (CSV) from ' +
        'your broker, or the consolidated Form 1099-B CSV, and upload that file.',
    );
  }

  const { dayFirst } = format;
  const trades: CapitalGainsTrade[] = [];
  const warnings: string[] = [];
  let assumedShortTerm = 0;

  const delimiter = detectDelimiter(lines[headerIndex]);
  for (const line of lines.slice(headerIndex + 1)) {
    const row = splitCsvLine(line, delimiter);
    const security = cell(row, columns.security)?.replace(/^"|"$/g, '') ?? '';
    if (!security || /^(total|grand total|subtotal)\b/i.test(security)) continue;

    const grossProceeds = toNumber(cell(row, columns.grossProceeds));
    const proceeds = toNumber(cell(row, columns.proceeds));
    const acquisitionCost = toNumber(cell(row, columns.acquisitionCost));
    const cost = toNumber(cell(row, columns.cost));
    const declaredGain = toNumber(cell(row, columns.gain));
    const quantity = toNumber(cell(row, columns.quantity));
    const tds = toNumber(cell(row, columns.tds));
    const buyDate = toIsoDate(cell(row, columns.buyDate), dayFirst);
    const sellDate = toIsoDate(cell(row, columns.sellDate), dayFirst);
    const assetClass = classifyAsset(
      row,
      columns,
      format,
      buyDate !== undefined && buyDate === sellDate,
    );
    const hasAmounts =
      grossProceeds !== undefined ||
      proceeds !== undefined ||
      acquisitionCost !== undefined ||
      cost !== undefined ||
      declaredGain !== undefined;
    const hasRawAmountCells = [
      columns.grossProceeds,
      columns.proceeds,
      columns.acquisitionCost,
      columns.cost,
      columns.gain,
    ].some((index) => {
      const value = cell(row, index);
      return value !== undefined && value.trim() !== '';
    });
    const hasVdaActivityEvidence =
      hasRawAmountCells ||
      quantity !== undefined ||
      tds !== undefined ||
      buyDate !== undefined ||
      sellDate !== undefined;
    if (!hasAmounts && !(assetClass === 'vda' && hasVdaActivityEvidence)) continue;

    const reportedGain =
      declaredGain !== undefined
        ? declaredGain
        : (proceeds ?? grossProceeds) !== undefined && (cost ?? acquisitionCost) !== undefined
          ? (proceeds ?? grossProceeds)! - (cost ?? acquisitionCost)!
          : undefined;
    if (reportedGain === undefined && assetClass !== 'vda') {
      warnings.push(`Skipped "${security}": the row has no realised gain or proceeds and cost.`);
      continue;
    }

    const isCapitalGain = assetClass === 'equity' || assetClass === 'other';
    const term = classifyTerm(row, columns, buyDate, sellDate, assetClass);
    if (term === undefined && isCapitalGain) assumedShortTerm += 1;
    const isVda = assetClass === 'vda';
    const hasVerifiedVdaAmounts = grossProceeds !== undefined && acquisitionCost !== undefined;
    const gainNeedsManualReview = isVda && !hasVerifiedVdaAmounts;
    const gain = isVda
      ? hasVerifiedVdaAmounts
        ? grossProceeds - acquisitionCost
        : 0
      : reportedGain ?? 0;
    if (gainNeedsManualReview) {
      const missing = [
        grossProceeds === undefined ? 'gross sale consideration' : '',
        acquisitionCost === undefined ? 'acquisition cost' : '',
      ].filter(Boolean);
      warnings.push(
        `Crypto trade "${security}" was not included in the imported gain because the statement ` +
          `does not clearly report ${missing.join(' and ')}. Enter or correct this gain manually; ` +
          'VDA selling expenses are not deductible.',
      );
    }

    trades.push({
      security,
      quantity,
      buyDate,
      sellDate,
      proceeds: (isVda ? grossProceeds ?? proceeds : proceeds ?? grossProceeds) ?? 0,
      proceedsReported: grossProceeds !== undefined || proceeds !== undefined,
      grossProceedsReported: grossProceeds !== undefined,
      cost:
        (isVda ? acquisitionCost ?? cost : cost ?? acquisitionCost) ??
        ((proceeds ?? grossProceeds) !== undefined ? (proceeds ?? grossProceeds)! - gain : 0),
      acquisitionCostReported: acquisitionCost !== undefined,
      gain,
      gainNeedsManualReview,
      term: term ?? 'short',
      assetClass,
      tds,
    });
  }

  if (assumedShortTerm > 0) {
    warnings.push(
      `${assumedShortTerm} row${assumedShortTerm === 1 ? '' : 's'} had no holding period or term ` +
        'column, so the gain was treated as short-term. Check those amounts before filing.',
    );
  }

  const india: IndiaCapitalGainsTotals = {
    equitySTCG: 0,
    equityLTCG: 0,
    otherSTCG: 0,
    otherLTCG: 0,
  };
  const us: UsCapitalGainsTotals = { shortTermGains: 0, longTermGains: 0 };

  const trading = { fno: 0, intraday: 0 };
  const vda = { gains: 0, losses: 0, saleConsideration: 0, tdsDeducted: 0 };
  const vdaTrades = trades.filter((trade) => trade.assetClass === 'vda');
  const hasUnverifiedVdaGain = vdaTrades.some((trade) => trade.gainNeedsManualReview);
  const hasUnverifiedVdaProceeds = vdaTrades.some((trade) => !trade.grossProceedsReported);

  for (const trade of trades) {
    if (trade.assetClass === 'vda') {
      if (!trade.gainNeedsManualReview) {
        if (trade.gain >= 0) vda.gains += trade.gain;
        else vda.losses -= trade.gain;
      }
      if (trade.grossProceedsReported) vda.saleConsideration += trade.proceeds;
      vda.tdsDeducted += trade.tds ?? 0;
      continue;
    }
    if (trade.assetClass === 'fno' || trade.assetClass === 'intraday') {
      trading[trade.assetClass] += trade.gain;
      continue;
    }
    if (trade.assetClass === 'equity') {
      if (trade.term === 'long') india.equityLTCG += trade.gain;
      else india.equitySTCG += trade.gain;
    } else if (trade.term === 'long') {
      india.otherLTCG += trade.gain;
    } else {
      india.otherSTCG += trade.gain;
    }

    if (trade.term === 'long') us.longTermGains += trade.gain;
    else us.shortTermGains += trade.gain;
  }

  if (hasUnverifiedVdaGain) {
    vda.gains = 0;
    vda.losses = 0;
    warnings.push(
      'No VDA gain/loss totals were imported from this statement because at least one crypto row ' +
        'needs manual correction. Existing entered totals are left unchanged; correct the full ' +
        'totals manually before filing.',
    );
  }
  if (hasUnverifiedVdaProceeds) vda.saleConsideration = 0;

  const round = (value: number) => Math.round(value * 100) / 100;
  india.equitySTCG = round(india.equitySTCG);
  india.equityLTCG = round(india.equityLTCG);
  india.otherSTCG = round(india.otherSTCG);
  india.otherLTCG = round(india.otherLTCG);
  us.shortTermGains = round(us.shortTermGains);
  us.longTermGains = round(us.longTermGains);

  trading.fno = round(trading.fno);
  trading.intraday = round(trading.intraday);
  vda.gains = round(vda.gains);
  vda.losses = round(vda.losses);
  vda.saleConsideration = round(vda.saleConsideration);
  vda.tdsDeducted = round(vda.tdsDeducted);

  return { format: format.id, currency: format.currency, trades, india, us, trading, vda, warnings };
}

/** Splits signed statement totals into the gain and loss fields of the tax form. */
export function toCapitalGainsInput(totals: IndiaCapitalGainsTotals): CapitalGainsInput {
  const gain = (value: number) => Math.max(0, value);
  const loss = (value: number) => Math.max(0, -value);
  return {
    equitySTCG: gain(totals.equitySTCG),
    equityLTCG: gain(totals.equityLTCG),
    otherSTCG: gain(totals.otherSTCG),
    otherLTCG: gain(totals.otherLTCG),
    shortTermLoss: loss(totals.equitySTCG) + loss(totals.otherSTCG),
    longTermLoss: loss(totals.equityLTCG) + loss(totals.otherLTCG),
  };
}
