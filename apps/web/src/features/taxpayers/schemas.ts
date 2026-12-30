import { z } from "zod";

import { isRuc, taxpayerSchema } from "@/utils/taxpayer";

/** Rows of each page of the table. */
export const PAGE_SIZE = 20;

/** The API does not accept longer searches. */
export const MAX_SEARCH = 100;

/**
 * What a person looks for: a RUC or some words of a name. Eight or more digits alone are a RUC with
 * a mistake, or an identity card, because no name looks like that.
 */
export const searchSchema = z
  .string()
  .trim()
  .max(MAX_SEARCH)
  .refine((text) => isRuc(text) || !/^\d{8,}$/.test(text));

export const formSchema = z.object({ search: searchSchema });

export const taxpayersSchema = z.object({ total: z.number(), items: z.array(taxpayerSchema) });

export const registrySchema = z.object({
  /** Null if no sync has run yet. */
  sync: z
    .object({
      status: z.enum(["running", "succeeded", "unchanged", "failed"]),
      finishedAt: z.string().nullable(),
    })
    .nullable(),
});
