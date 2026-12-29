import {
  createMcpHandler,
  hostHeaderValidationResponse,
  McpServer,
} from "@modelcontextprotocol/server";
import { Client } from "padron-ruc-sunat";

import { authenticate } from "./auth.ts";
import type { Config } from "./config.ts";
import { registerLookup } from "./lookup.ts";

/** Builds the MCP server of one request, whose tools use the key of that request. */
function createServer(client: Client): McpServer {
  const server = new McpServer({ name: "padron-ruc-sunat", version: "0.1.0" });
  registerLookup(server, client);
  return server;
}

/** Creates the HTTP handler: `/healthz` for probes and `/mcp` for clients. */
export function createApp({
  apiUrl,
  allowedHosts,
}: Pick<Config, "apiUrl" | "allowedHosts">): (request: Request) => Promise<Response> {
  const createClient = (apiKey: string) => new Client(apiKey, { baseUrl: apiUrl });
  const mcp = createMcpHandler(({ authInfo }) => createServer(createClient(authInfo?.token ?? "")));

  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") {
      return Response.json({ status: "ok" });
    }
    if (pathname !== "/mcp") {
      return new Response("Not found", { status: 404 });
    }
    // The SDK handler does not validate Host itself; this blocks DNS rebinding.
    const rejection = hostHeaderValidationResponse(request, allowedHosts);
    if (rejection) return rejection;
    const auth = await authenticate(request, createClient);
    return auth instanceof Response ? auth : mcp.fetch(request, { authInfo: auth });
  };
}
