import type { McpServer } from "@modelcontextprotocol/server";
import {
  APIError,
  type Client,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "peru-ruc-lookup";
import * as z from "zod";

const text = z.string().nullable();
const inputSchema = z.object({
  ruc: z
    .string()
    .regex(/^[0-9]{11}$/, "The RUC must have exactly 11 digits.")
    .describe("RUC of the taxpayer: 11 digits, as text, with its leading zeros."),
});
const outputSchema = z.object({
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

/** Registers the tool that looks up a RUC with the key of the MCP client. */
export function registerLookup(server: McpServer, client: Client): void {
  server.registerTool(
    "lookup_ruc",
    {
      title: "Look up a RUC",
      description:
        "Returns the name, tax status and address of a Peruvian taxpayer, person or company, " +
        "from its RUC. The data comes from the registry that SUNAT publishes every day. " +
        "A null value is not in the registry. It cannot search by name.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ ruc }, ctx) => {
      try {
        const structuredContent = { ...(await client.lookup(ruc, ctx.mcpReq.signal)) };
        return {
          structuredContent,
          content: [{ type: "text", text: JSON.stringify(structuredContent) }],
        };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: explain(error, ruc) }] };
      }
    },
  );
}

/** Tells the model what happened and whether trying again makes sense. */
function explain(error: unknown, ruc: string): string {
  if (error instanceof NotFoundError) return `The RUC ${ruc} is not in the registry.`;
  if (error instanceof UnauthorizedError) return "The API key is not valid.";
  if (error instanceof ForbiddenError) return "The API key is not allowed to look up a RUC.";
  if (error instanceof APIError && error.code === "no_data")
    return "The registry has not been loaded yet. Try again in a few minutes.";
  if (error instanceof APIError && error.code === "rate_limited")
    return "The API key has reached its limit of requests per minute. Try again in a minute.";
  const cause = error instanceof Error && error.cause ? ` (${String(error.cause)})` : "";
  console.error(`lookup failed: ${String(error)}${cause}`);
  if (error instanceof APIError)
    return `The registry API failed (HTTP ${error.status}). Try again later.`;
  return "The registry API cannot be reached. Try again later.";
}
