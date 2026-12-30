import { PAGE_SIZE } from "@/features/team/schemas";
import { getApi } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { pageOf, route } from "@/lib/route";

/** Active keys of each owner, or null if the API does not answer: the list works without it. */
async function countKeys(): Promise<Map<string | null, number> | null> {
  try {
    const counts = new Map<string | null, number>();
    for (const { owner } of await getApi().listKeys()) {
      counts.set(owner, (counts.get(owner) ?? 0) + 1);
    }
    return counts;
  } catch (error) {
    console.error("The API did not list the keys:", error);
    return null;
  }
}

export const GET = route("team:manage", async ({ request }) => {
  const [{ team }, counts] = await Promise.all([getAuth(), countKeys()]);
  const { total, items } = team.members(pageOf(request, PAGE_SIZE));
  return {
    total,
    items: items.map((member) =>
      Object.assign(member, { keys: counts && (counts.get(member.id) ?? 0) }),
    ),
  };
});
