/** Splits one row of a CSV, tab or semicolon separated file, honouring quoted cells. */
export function splitCsvLine(line: string): string[] {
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
  const delimiter = delimiters.has('\t') ? '\t' : delimiters.has(';') && !delimiters.has(',') ? ';' : ',';
  const cells: string[] = [];
  let current = '';
  inQuotes = false;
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

export function toNumber(cell: string | undefined): number | undefined {
  if (cell === undefined) return undefined;
  const cleaned = cell.replace(/[₹$,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!cleaned || !/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(cleaned)) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}
