import {
  createMcpHandler,
  hostHeaderValidationResponse,
  McpServer,
} from "@modelcontextprotocol/server";
import { Client } from "peru-ruc-lookup";

import { authenticate } from "./auth.ts";
import { readClientInfo, withSession } from "./client-info.ts";
import type { Config } from "./config.ts";
import { registerLookup } from "./lookup.ts";
import { registerSearch } from "./search.ts";

/** Builds the MCP server of one request, whose tools use the key of that request. */
function createServer(client: Client): McpServer {
  const server = new McpServer({ name: "peru-ruc-lookup", version: "0.1.0" });
  registerLookup(server, client);
  registerSearch(server, client);
  return server;
}

/** Creates an API client that also tells the API which MCP client it works for. */
function createClient(baseUrl: string, apiKey: string, clientInfo: string): Client {
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set("MCP-Client", clientInfo);
    return fetch(input, { ...init, headers });
  };
  return new Client(apiKey, {
    baseUrl,
    fetch: Object.assign(send, { preconnect: fetch.preconnect }),
  });
}

/** Creates the HTTP handler: `/healthz` for probes and `/mcp` for clients. */
export function createApp({
  apiUrl,
  allowedHosts,
}: Pick<Config, "apiUrl" | "allowedHosts">): (request: Request) => Promise<Response> {
  const mcp = createMcpHandler(({ authInfo }) =>
    createServer(createClient(apiUrl, authInfo?.token ?? "", authInfo?.clientId ?? "")),
  );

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
    const info = await readClientInfo(request);
    const auth = await authenticate(request, info.encoded, (key) =>
      createClient(apiUrl, key, info.encoded),
    );
    if (auth instanceof Response) return auth;
    return withSession(await mcp.fetch(request, { authInfo: auth }), info);
  };
}
