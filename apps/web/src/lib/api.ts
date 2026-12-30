import { APIError, Client, InvalidRUCError, NetworkError } from "peru-ruc-lookup";
import { z } from "zod";

import "server-only";

const environment = z.object({
  API_URL: z.url({ protocol: /^https?$/, error: "must be an address" }).optional(),
  API_ADMIN_KEY: z.string({ error: "is required" }).min(32, "must have at least 32 characters"),
});

let client: Client | undefined;

/** The API with its owner key, which never leaves the server. */
export function getApi(): Client {
  if (client) return client;
  const { API_URL, API_ADMIN_KEY } = process.env;
  const result = environment.safeParse({ API_URL: API_URL || undefined, API_ADMIN_KEY });
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  ${String(issue.path[0])}: ${issue.message}`,
    );
    throw new Error(`Invalid configuration:\n${problems.join("\n")}`);
  }
  const { API_URL: baseUrl, API_ADMIN_KEY: key } = result.data;
  client = new Client(key, baseUrl ? { baseUrl } : {});
  return client;
}

/** How the platform answers the problems that the API explains. */
const failures: Record<string, { status: number; code: string }> = {
  invalid_schedule: { status: 400, code: "invalid_schedule" },
  invalid_ruc: { status: 400, code: "invalid_ruc" },
  key_not_found: { status: 404, code: "not_found" },
  invalid_key: { status: 400, code: "invalid_request" },
  invalid_query: { status: 400, code: "invalid_search" },
  ruc_not_found: { status: 404, code: "ruc_not_found" },
  no_data: { status: 503, code: "no_data" },
  search_unavailable: { status: 503, code: "search_unavailable" },
};

/** The answer for an error of the API, or undefined if the error is another one. */
export function apiFailure(error: unknown) {
  if (error instanceof InvalidRUCError) return failures["invalid_ruc"];
  if (!(error instanceof APIError || error instanceof NetworkError)) return undefined;
  const known = error instanceof APIError ? failures[error.code ?? ""] : undefined;
  if (!known) console.error("The API failed:", error);
  return known ?? { status: 502, code: "api_unavailable" };
}

/** Revokes the keys of a member whose scope is not allowed any more. */
export async function revokeKeys(memberId: string, allowed: string[]): Promise<void> {
  const api = getApi();
  const keys = await api.listKeys();
  const ended = keys.filter(({ owner, scope }) => owner === memberId && !allowed.includes(scope));
  await Promise.all(ended.map(({ id }) => api.revokeKey(id)));
}
