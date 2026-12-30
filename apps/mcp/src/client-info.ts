import { CLIENT_INFO_META_KEY } from "@modelcontextprotocol/server";
import * as z from "zod";

const sessionHeader = "Mcp-Session-Id";
const maxLength = 100;

const infoSchema = z.object({ name: z.string(), version: z.string().catch("") });
const messageSchema = z.object({
  method: z.string(),
  params: z.object({
    clientInfo: z.unknown().optional(),
    _meta: z.object({ [CLIENT_INFO_META_KEY]: z.unknown().optional() }).optional(),
  }),
});

/** What a client says about itself. It is untrusted: never use it to authorize. */
export interface ClientInfo {
  /** As the API expects it: a query string with the name and the version. */
  encoded: string;
  /** The session ID to answer with, if the client will not repeat its name. */
  session?: string;
}

/**
 * Finds the name and version that the client declares. Since the protocol of 2026 they come
 * in every request. Before, only in `initialize`, so the answer to it includes them in the
 * session ID, which clients repeat. That way the server keeps no sessions.
 */
export async function readClientInfo(request: Request): Promise<ClientInfo> {
  const message = messageSchema.safeParse(await readBody(request)).data;
  const initializing = message?.method === "initialize";
  const declared = initializing
    ? message.params.clientInfo
    : // oxlint-disable-next-line no-underscore-dangle
      message?.params._meta?.[CLIENT_INFO_META_KEY];
  const info = infoSchema.safeParse(declared).data;
  if (info) {
    const encoded = encode(info.name, info.version);
    if (!initializing) return { encoded };
    const session = `${crypto.randomUUID()}.${Buffer.from(encoded).toString("base64url")}`;
    return { encoded, session };
  }
  const [, saved = ""] = request.headers.get(sessionHeader)?.split(".") ?? [];
  // It may not be ours, so encode it again.
  const values = new URLSearchParams(Buffer.from(saved, "base64url").toString());
  return { encoded: encode(values.get("name") ?? "", values.get("version") ?? "") };
}

/** Adds the session ID to the answer of a successful `initialize`. */
export function withSession(response: Response, { session }: ClientInfo): Response {
  if (!session || !response.ok) return response;
  const headers = new Headers(response.headers);
  headers.set(sessionHeader, session);
  return new Response(response.body, { status: response.status, headers });
}

function encode(name: string, version: string): string {
  const values = { name: name.slice(0, maxLength), version: version.slice(0, maxLength) };
  return String(new URLSearchParams(values));
}

/** Reads a copy of the body. The MCP SDK answers if it is not valid. */
async function readBody(request: Request): Promise<unknown> {
  if (request.method !== "POST") return undefined;
  return request
    .clone()
    .json()
    .catch(() => undefined);
}
