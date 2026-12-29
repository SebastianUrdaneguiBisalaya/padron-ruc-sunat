import {
  createMcpHandler,
  hostHeaderValidationResponse,
  McpServer,
} from "@modelcontextprotocol/server";

/** Builds the MCP server. Tools are registered here, once per request. */
export function createServer(): McpServer {
  return new McpServer({ name: "padron-ruc-sunat", version: "0.1.0" });
}

/** Creates the HTTP handler: `/healthz` for probes and `/mcp` for clients. */
export function createApp(allowedHosts: string[]): (request: Request) => Promise<Response> {
  const mcp = createMcpHandler(createServer);

  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/healthz") {
      return Response.json({ status: "ok" });
    }
    if (pathname !== "/mcp") {
      return new Response("Not found", { status: 404 });
    }
    // The SDK handler does not validate Host itself; this blocks DNS rebinding.
    return hostHeaderValidationResponse(request, allowedHosts) ?? mcp.fetch(request);
  };
}
