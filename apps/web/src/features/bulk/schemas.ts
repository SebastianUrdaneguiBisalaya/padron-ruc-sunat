import { z } from "zod";

import { isRuc, taxpayerSchema } from "@/utils/taxpayer";
import type { Taxpayer } from "@/utils/taxpayer";

import type { CsvTable } from "./csv";

/** RUCs of each lookup, counting the repeated ones. */
export const MAX_RUCS = 10_000;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** The API does not accept more in one request. */
export const BATCH_SIZE = 100;

/** Rows of each page of the results. */
export const PAGE_SIZE = 20;

export const batchSchema = z.object({
  rucs: z.array(z.string().refine(isRuc)).min(1).max(BATCH_SIZE),
});

export const resultsSchema = z.object({
  results: z.array(
    z.object({
      ruc: z.string(),
      status: z.enum(["found", "not_found", "invalid"]),
      taxpayer: taxpayerSchema.nullable(),
    }),
  ),
});
export type Result = z.infer<typeof resultsSchema>["results"][number];

export const outcomes = ["found", "not_found", "invalid", "pending"] as const;
export type Outcome = (typeof outcomes)[number];

/** A RUC of the list. It is pending until its result arrives. */
export interface Row {
  ruc: string;
  status: Outcome;
  taxpayer: Taxpayer | null;
}

export interface FormValues {
  text: string;
  table: CsvTable | null;
  /** Which column of the file has the RUCs, from 0. */
  column: number;
}

export const formSchema = z
  .object({
    text: z.string(),
    table: z.custom<CsvTable>().nullable(),
    column: z.number(),
  })
  .refine((values) => entriesOf(values).length <= MAX_RUCS, { path: ["text"] });

/** What was pasted and the chosen column of the file, together. */
export function entriesOf({ text, table, column }: FormValues): string[] {
  const pasted = text.split(/[\s,;|"']+/);
  const read = table?.rows.map((row) => row[column]?.trim() ?? "") ?? [];
  return [...pasted, ...read].filter((entry) => entry !== "");
}
