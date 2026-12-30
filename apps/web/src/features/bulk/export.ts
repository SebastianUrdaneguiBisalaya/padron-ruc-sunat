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

/** One line for each RUC, with every field of the registry. */
export function toCsv(rows: Row[], fields: Fields, texts: (typeof bulkTexts)["en"]): string {
  const { ruc, ...others } = fields;
  const names = Object.keys(others) as (keyof typeof others)[];
  const lines = [
    [ruc, texts.result, ...Object.values(others)],
    ...rows.map((row) => [
      row.ruc,
      texts.outcomes[row.status],
      ...names.map((name) => row.taxpayer?.[name] ?? ""),
    ]),
  ];
  // Without the mark at the start, Excel breaks the accents.
  return `\uFEFF${lines.map((line) => line.map(cell).join(",")).join("\r\n")}\r\n`;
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
