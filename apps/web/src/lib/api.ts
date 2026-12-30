import { Client } from "peru-ruc-lookup";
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

/** Revokes the keys of a member whose scope is not allowed any more. */
export async function revokeKeys(memberId: string, allowed: string[]): Promise<void> {
  const api = getApi();
  const keys = await api.listKeys();
  const ended = keys.filter(({ owner, scope }) => owner === memberId && !allowed.includes(scope));
  await Promise.all(ended.map(({ id }) => api.revokeKey(id)));
}
