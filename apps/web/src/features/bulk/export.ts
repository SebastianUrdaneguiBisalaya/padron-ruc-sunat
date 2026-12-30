import type { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import type { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";

import type { Row } from "./schemas";

type Fields = (typeof taxpayerTexts)["en"]["fields"];

/** Spreadsheets run the cells that start like this. An apostrophe makes them a text. */
const FORMULA = /^[=+\-@\t\r\n]/;

function cell(value: string): string {
  const text = FORMULA.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

const line = (values: string[]) => `${values.map(cell).join(",")}\r\n`;

/** Rows between two updates of the progress. */
const PART = 500;

/**
 * One line for each RUC, with every field of the registry. It tells how much is done, from 0 to 1,
 * and stops after each part so that the page can show it.
 */
export async function toCsv(
  rows: Row[],
  fields: Fields,
  texts: (typeof bulkTexts)["en"],
  onProgress: (done: number) => void,
): Promise<string> {
  const { ruc, ...others } = fields;
  const names = Object.keys(others) as (keyof typeof others)[];
  // Without the mark at the start, Excel breaks the accents.
  let csv = `\uFEFF${line([ruc, texts.result, ...Object.values(others)])}`;
  for (let start = 0; start < rows.length; start += PART) {
    for (const row of rows.slice(start, start + PART)) {
      const values = names.map((name) => row.taxpayer?.[name] ?? "");
      csv += line([row.ruc, texts.outcomes[row.status], ...values]);
    }
    onProgress(Math.min(1, (start + PART) / rows.length));
    // oxlint-disable-next-line no-await-in-loop -- the parts go in order
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return csv;
}

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start the download a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
