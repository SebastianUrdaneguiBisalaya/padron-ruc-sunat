import type { Member, Team } from "@peru-ruc-lookup/auth";
import { can } from "@peru-ruc-lookup/auth/roles";
import type { Key } from "peru-ruc-lookup";
import { z } from "zod";

import { pageOf, RouteError } from "@/lib/route";

import { PAGE_SIZE, states } from "./schemas";

import "server-only";

export function ownersOf(team: Team) {
  return team
    .members({ limit: Number.MAX_SAFE_INTEGER, offset: 0 })
    .items.filter((person) => !person.blocked)
    .map(({ id, email, role }) => ({ id, email, role }));
}

export function checkOwner(member: Member, key: Key) {
  if (key.owner !== member.id && !can(member.role, "keys:manage-all"))
    throw new RouteError("not_found");
}

export function stateOf(key: Key) {
  if (key.revokedAt) return "revoked";
  return key.expiresAt && key.expiresAt.getTime() <= Date.now() ? "expired" : "active";
}

type Page = { limit: number; offset: number; owner?: string };
/** Only general keys and state filters require scanning multiple upstream pages. */
export async function list<T extends { key: Key }>(
  member: Member,
  request: Request,
  load: (options: Page) => Promise<{ items: T[]; total: number }>,
) {
  const query = new URL(request.url).searchParams;
  const owner = can(member.role, "keys:manage-all")
    ? z
        .string()
        .max(100)
        .parse(query.get("owner") ?? "")
    : member.id;
  const state = z.enum(states).parse(query.get("state") ?? "all");
  const page = pageOf(request, PAGE_SIZE);
  const filter = owner && owner !== "general" ? { owner } : {};
  const visible = ({ key }: T) =>
    (!owner || key.owner === (owner === "general" ? null : owner)) &&
    (state === "all" || stateOf(key) === state);
  if (owner !== "general" && state === "all") {
    const { items, total } = await load({ ...page, ...filter });
    return { items: items.filter(visible), total };
  }
  let total = 0;
  const items: T[] = [];
  let offset = 0;
  while (true) {
    // oxlint-disable-next-line no-await-in-loop -- each page tells us whether there is another
    const batch = await load({ ...filter, limit: 100, offset });
    for (const row of batch.items) {
      if (!visible(row)) continue;
      if (total >= page.offset && items.length < page.limit) items.push(row);
      total++;
    }
    offset += batch.items.length;
    if (!batch.items.length || offset >= batch.total) break;
  }
  return { items, total };
}
