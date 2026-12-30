import { isRuc } from "@/utils/taxpayer";

export interface CsvTable {
  name: string;
  /** The names of the columns, or null if the file starts with data. */
  header: string[] | null;
  rows: string[][];
  columns: number;
}

/** Reads a file in the browser and tells how much is done, from 0 to 1. */
export async function readFile(file: Blob, onProgress: (done: number) => void): Promise<string> {
  const bytes = new Uint8Array(file.size);
  const reader = file.stream().getReader();
  let read = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the parts come in order
    const { done, value } = await reader.read();
    if (done) return decode(bytes);
    bytes.set(value, read);
    read += value.length;
    onProgress(read / file.size);
  }
}

/** Excel saves CSV files as UTF-8, Windows-1252 or UTF-16, and does not say which one. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The separator depends on the country of the computer that saved the file. */
function delimiterOf(text: string): string {
  const line = /^.*/.exec(text)?.[0] ?? "";
  const count = (delimiter: string) => line.split(delimiter).length;
  return [",", ";", "\t", "|"].reduce((best, each) => (count(each) > count(best) ? each : best));
}

function parseRows(text: string): string[][] {
  const delimiter = delimiterOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += char;
        i++;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") endRow();
    else cell += char;
  }
  endRow();
  return rows;
}

export function parseCsv(name: string, text: string): CsvTable {
  const rows = parseRows(text);
  // Names of columns are never only digits.
  const named = rows[0]?.every((cell) => !/^\d+$/.test(cell.trim())) ?? false;
  const header = named ? (rows.shift() ?? null) : null;
  const columns = rows.reduce((most, row) => Math.max(most, row.length), header?.length ?? 0);
  return { name, header, rows, columns };
}

/** The column that looks like the one of the RUCs, by its first rows. */
export function guessColumn({ rows, columns }: CsvTable): number {
  const sample = rows.slice(0, 100);
  const count = (column: number) => sample.filter((row) => isRuc(row[column]?.trim() ?? "")).length;
  let best = 0;
  for (let column = 1; column < columns; column++) if (count(column) > count(best)) best = column;
  return best;
}
