import type { McpServer } from "@modelcontextprotocol/server";
import type { Client } from "peru-ruc-lookup";
import * as z from "zod";

import { annotations, answer, taxpayerSchema } from "./taxpayer.ts";

/** Registers the tools that look up RUCs with the key of the MCP client. */
export function registerLookup(server: McpServer, client: Client): void {
  server.registerTool(
    "lookup_ruc",
    {
      title: "Look up a RUC",
      description:
        "Returns the name, tax status and address of a Peruvian taxpayer, person or company, " +
        "from its RUC. The data comes from the registry that SUNAT publishes every day. " +
        "A null value is not in the registry. To search by name, use search_taxpayers.",
      inputSchema: z.object({
        ruc: z
          .string()
          .regex(/^[0-9]{11}$/, "The RUC must have exactly 11 digits.")
          .describe("RUC of the taxpayer: 11 digits, as text, with its leading zeros."),
      }),
      outputSchema: taxpayerSchema,
      annotations,
    },
    ({ ruc }, ctx) =>
      answer(
        async () => ({ ...(await client.lookup(ruc, ctx.mcpReq.signal)) }),
        `The RUC ${ruc} is not in the registry.`,
      ),
  );

  server.registerTool(
    "lookup_rucs",
    {
      title: "Look up several RUCs",
      description:
        "Looks up from 1 to 100 RUCs at once, and returns one result for each, in the same order. " +
        "A RUC that is invalid or is not in the registry does not affect the others. " +
        "Prefer it to several calls to lookup_ruc.",
      inputSchema: z.object({
        rucs: z
          .array(z.string())
          .min(1)
          .max(100)
          .describe("RUCs of 11 digits, as text, with their leading zeros."),
      }),
      outputSchema: z.object({
        results: z.array(
          z.object({
            ruc: z.string(),
            status: z
              .enum(["found", "not_found", "invalid"])
              .describe("Invalid means that it does not have exactly 11 digits."),
            taxpayer: taxpayerSchema.nullable().describe("Null unless the status is found."),
          }),
        ),
      }),
      annotations,
    },
    ({ rucs }, ctx) =>
      answer(async () => ({ results: await client.lookupMany(rucs, ctx.mcpReq.signal) })),
  );
}
