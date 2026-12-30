import { z } from "zod";

import { timeZone } from "@/lib/time-zone";

export const PAGE_SIZE = 20;

export const states = ["all", "active", "expired", "revoked"] as const;
export const ranges = ["today", "1", "3", "6", "12", "custom"] as const;
export const measures = ["requests", "errors", "rucs", "averageLatencyMs"] as const;
export const idSchema = z.string().regex(/^[0-9a-f]{32}$/);
const scope = z.enum(["read", "write"]);

export const expiry = (day: string) => new Date(day + "T23:59:59-05:00");
export const createSchema = z.object({
  name: z.string().trim().min(1),
  scope,
  owner: z.string().max(100).optional(),
  limit: z
    .union([
      z.literal(""),
      z
        .string()
        .regex(/^\d+$/)
        .refine((value) => Number(value) >= 1 && Number(value) <= 1_000_000),
    ])
    .optional(),
  expires: z
    .union([z.literal(""), z.iso.date().refine((day) => expiry(day).getTime() > Date.now())])
    .optional(),
});
export type NewKey = z.infer<typeof createSchema>;

const date = z.iso.datetime();
const key = z.object({
  id: idSchema,
  name: z.string(),
  owner: z.string().nullable(),
  scope,
  lastUsedAt: date.nullable(),
  expiresAt: date.nullable(),
  requestsPerMinute: z.int().nullable(),
});
const usage = z.object({
  requests: z.int(),
  errors: z.int(),
  rucs: z.int(),
  averageLatencyMs: z.number().nullable(),
});
const summary = usage.extend({ key, state: z.enum(["active", "expired", "revoked"]) });
const client = z.object({
  key,
  name: z.string().nullable(),
  version: z.string().nullable(),
  lastUsedAt: date,
});
export const keysSchema = z.object({ items: z.array(summary), total: z.int() });
export const clientsSchema = z.object({ items: z.array(client), total: z.int() });
export const detailSchema = usage.extend({ key, points: z.array(usage.extend({ start: date })) });
export type Summary = z.infer<typeof summary>;
export type ClientRow = z.infer<typeof client>;

export const customSchema = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => {
    const end = new Date(from);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    return from <= to && new Date(to) < end;
  });

/** Both ends are included. Clamp the start when the previous month was shorter. */
export function usagePeriod(params: URLSearchParams, now = new Date()) {
  const range = z.enum(ranges).parse(params.get("range") ?? "1");
  if (range === "custom") return customSchema.parse(Object.fromEntries(params));
  const to = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  if (range === "today") return { from: to, to, interval: "hour" as const };
  const first = new Date(to);
  const day = first.getUTCDate();
  first.setUTCMonth(first.getUTCMonth() - Number(range), 1);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  first.setUTCDate(Math.min(day, last.getUTCDate()) + 1);
  return { from: first.toISOString().slice(0, 10), to };
}
