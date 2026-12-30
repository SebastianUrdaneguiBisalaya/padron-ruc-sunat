import { APIError } from "peru-ruc-lookup";

import { PAGE_SIZE, rangeSchema } from "@/features/syncs/schemas";
import { getApi } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { route, pageOf } from "@/lib/route";

export const GET = route("platform:use", async ({ request }) => {
  const range = rangeSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  const { items, total } = await getApi().listSyncs(
    {
      ...pageOf(request, PAGE_SIZE),
      ...(range.from && { from: range.from }),
      ...(range.to && { to: range.to }),
    },
    request.signal,
  );
  const { team } = await getAuth();
  const people = new Map(
    team
      .members({ limit: Number.MAX_SAFE_INTEGER, offset: 0 })
      .items.filter((person) => !person.blocked)
      .map((person) => [person.id, person.email]),
  );
  return {
    total,
    items: items.map(({ actor, ...run }) =>
      Object.assign(run, {
        source: actor.source,
        label:
          actor.source === "member"
            ? (people.get(actor.identity ?? "") ?? null)
            : (actor.name ?? null),
      }),
    ),
  };
});

export const POST = route("registry:sync", async ({ request, member }) => {
  const api = getApi();
  try {
    return await api.startSyncAs(member.id, request.signal);
  } catch (error) {
    if (error instanceof APIError && error.code === "sync_running")
      return api.latestSync(request.signal);
    throw error;
  }
});
