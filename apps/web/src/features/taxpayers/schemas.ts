import { z } from "zod";

/** Rows of each page of the table. */
export const PAGE_SIZE = 20;

/** The API does not accept longer searches. */
export const MAX_SEARCH = 100;

const RUC = /^\d{11}$/;

export const isRuc = (text: string) => RUC.test(text);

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

const value = z.string().nullable();

const taxpayerSchema = z.object({
  ruc: z.string(),
  name: z.string(),
  status: z.string(),
  condition: value,
  ubigeo: value,
  streetType: value,
  streetName: value,
  zoneCode: value,
  zoneType: value,
  number: value,
  interior: value,
  lot: value,
  apartment: value,
  block: value,
  kilometer: value,
});
export type Taxpayer = z.infer<typeof taxpayerSchema>;

export const taxpayersSchema = z.object({ total: z.number(), items: z.array(taxpayerSchema) });
export { taxpayerSchema };

export const registrySchema = z.object({
  /** Null if no sync has run yet. */
  sync: z
    .object({
      status: z.enum(["running", "succeeded", "unchanged", "failed"]),
      finishedAt: z.string().nullable(),
    })
    .nullable(),
});
