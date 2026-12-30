import type { CallToolResult } from "@modelcontextprotocol/server";
import { APIError, ForbiddenError, NotFoundError, UnauthorizedError } from "peru-ruc-lookup";
import * as z from "zod";

const text = z.string().nullable();

/** A taxpayer as the tools return it. */
export const taxpayerSchema = z.object({
  ruc: z.string(),
  name: z.string().describe("Name of the person or company."),
  status: z.string().describe("For example ACTIVO. SUNAT cuts it to 20 characters."),
  condition: text.describe("Condition of the address, for example HABIDO."),
  ubigeo: text.describe("Code of the district: 2 digits of region, 2 of province, 2 of district."),
  streetType: text,
  streetName: text,
  zoneCode: text,
  zoneType: text,
  number: text.describe("Street number. It may be S/N, which means without number."),
  interior: text,
  lot: text,
  apartment: text.describe("Apartment number, not the region."),
  block: text,
  kilometer: text,
});

/** Every tool only reads the registry. */
export const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

/** Answers a tool call with the data, or tells the model why there is none. */
export async function answer(
  load: () => Promise<Record<string, unknown>>,
  notFound = "It is not in the registry.",
): Promise<CallToolResult> {
  try {
    const structuredContent = await load();
    return {
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    };
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: explain(error, notFound) }] };
  }
}

const explanations: Record<string, string> = {
  no_data: "The registry has not been loaded yet. Try again in a few minutes.",
  search_unavailable:
    "The search by name is not ready yet. Try again in a few minutes. Lookups by RUC work.",
  rate_limited: "The API key has reached its limit of requests per minute. Try again in a minute.",
  invalid_query: "The search is not valid. Use from 1 to 10 words, with up to 100 characters.",
};

/** Tells the model what happened and whether trying again makes sense. */
function explain(error: unknown, notFound: string): string {
  if (error instanceof NotFoundError) return notFound;
  if (error instanceof UnauthorizedError) return "The API key is not valid.";
  if (error instanceof ForbiddenError) return "The API key is not allowed to do this.";
  const known = error instanceof APIError ? explanations[error.code ?? ""] : undefined;
  if (known) return known;
  const cause = error instanceof Error && error.cause ? ` (${String(error.cause)})` : "";
  console.error(`request failed: ${String(error)}${cause}`);
  if (error instanceof APIError)
    return `The registry API failed (HTTP ${error.status}). Try again later.`;
  return "The registry API cannot be reached. Try again later.";
}
