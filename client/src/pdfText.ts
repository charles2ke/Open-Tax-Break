import type { TextItem } from 'pdfjs-dist/types/src/display/api';

/** Text whose baselines are this close, in PDF units, belongs to the same printed row. */
const ROW_TOLERANCE = 3;

/**
 * Extracts the text of a PDF in the browser, one line per printed row with the columns in reading
 * order. The PDF library is loaded only when a file is opened.
 */
export async function extractPdfText(file: File, password?: string): Promise<string> {
  const [pdfjs, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), password });
  try {
    const pdf = await task.promise;
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const rows: Array<{ y: number; items: Array<{ x: number; text: string }> }> = [];
      for (const item of items as TextItem[]) {
        if (!item.str?.trim()) continue;
        const [x, y] = [item.transform[4], item.transform[5]];
        const row = rows.find((candidate) => Math.abs(candidate.y - y) <= ROW_TOLERANCE);
        if (row) row.items.push({ x, text: item.str });
        else rows.push({ y, items: [{ x, text: item.str }] });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        lines.push(row.items.map((item) => item.text).join(' '));
      }
    }
    return lines.join('\n');
  } finally {
    await task.destroy();
  }
}

export function isPasswordError(error: unknown): boolean {
  return error instanceof Error && error.name === 'PasswordException';
}
