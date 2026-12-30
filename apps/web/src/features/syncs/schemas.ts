import { z } from "zod";
export const PAGE_SIZE = 20;
export const rangeSchema = z
  .object({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine(({ from, to }) => !from || !to || from <= to);
export const inputSchema = z.object({
  expression: z.string().trim().min(1),
  timezone: z.string().trim().min(1),
});
export const scheduleSchema = inputSchema.extend({ nextRun: z.iso.datetime() });
export const syncSchema = z.object({
  status: z.enum(["running", "failed", "unchanged", "succeeded"]),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  rowsLoaded: z.int(),
  rowsRejected: z.int(),
  error: z.string().nullable(),
  progress: z
    .object({
      stage: z.enum(["downloading", "loading", "indexing", "verifying"]),
      percent: z.number().nullable(),
      bytesReceived: z.number(),
      rowsLoaded: z.int(),
      rowsRejected: z.int(),
    })
    .nullable(),
});
export type Run = z.infer<typeof syncSchema>;
export const latestSchema = z.object({ sync: syncSchema.nullable() });
const entry = syncSchema.extend({
  source: z.enum(["member", "startup", "schedule", "api_key"]),
  label: z.string().nullable(),
});
export type Entry = z.infer<typeof entry>;
export const historySchema = z.object({ items: z.array(entry), total: z.int() });
