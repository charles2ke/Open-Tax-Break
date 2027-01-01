/** Guesses the separator of a CSV, tab or semicolon separated row, ignoring quoted cells. */
export function detectDelimiter(line: string): string {
  let inQuotes = false;
  const delimiters = new Set<string>();
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '"') {
      if (inQuotes && line[i + 1] === '"') i += 1;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (line[i] === '\t' || line[i] === ';' || line[i] === ',')) {
      delimiters.add(line[i]);
    }
  }
  return delimiters.has('\t') ? '\t' : delimiters.has(';') && !delimiters.has(',') ? ';' : ',';
}

/**
 * Splits one delimited row, honouring quoted cells. Pass the header row's delimiter for data rows,
 * whose digit-grouping commas would otherwise be mistaken for separators.
 */
export function splitCsvLine(line: string, delimiter = detectDelimiter(line)): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function normaliseHeader(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Cumulative amounts "to date" or "till date" are not transaction-date metadata. */
export function isTaxDateHeader(name: string): boolean {
  return /\bdate\b/i.test(name.replace(/\b(?:up to|to|till) date\b/gi, ''));
}

export function toNumber(cell: string | undefined): number | undefined {
  if (cell === undefined) return undefined;
  const cleaned = cell.replace(/[₹$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!cleaned || !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}
