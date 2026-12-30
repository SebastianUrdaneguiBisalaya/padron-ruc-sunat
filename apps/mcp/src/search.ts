import type { McpServer } from "@modelcontextprotocol/server";
import type { Client } from "peru-ruc-lookup";
import * as z from "zod";

import { annotations, answer, taxpayerSchema } from "./taxpayer.ts";

/** Registers the tool that searches by name with the key of the MCP client. */
export function registerSearch(server: McpServer, client: Client): void {
  server.registerTool(
    "search_taxpayers",
    {
      title: "Search taxpayers by name",
      description:
        "Finds Peruvian taxpayers, people or companies, whose name has all the given words, in " +
        "any order. It ignores case and accents. Results are in ascending RUC order, not by " +
        "relevance, so add words if there are too many.",
      inputSchema: z.object({
        name: z
          .string()
          .min(1)
          .max(100)
          .describe(
            "From 1 to 10 words of the name. Three or more letters also match the start of a word.",
          ),
        limit: z.int().min(1).max(100).default(20).describe("Taxpayers to return."),
        offset: z.int().min(0).default(0).describe("Taxpayers to skip, to see the next ones."),
      }),
      outputSchema: z.object({
        items: z.array(taxpayerSchema),
        count: z.int().describe("Taxpayers in this answer."),
        total: z.int().describe("Taxpayers that match, in all the pages."),
      }),
      annotations,
    },
    ({ name, limit, offset }, ctx) =>
      answer(async () => ({
        ...(await client.listTaxpayers({ search: name, limit, offset }, ctx.mcpReq.signal)),
      })),
  );
}
