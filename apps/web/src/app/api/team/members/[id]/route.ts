import { roleSchema } from "@/features/team/schemas";
import { getAuth } from "@/lib/auth";
import { route } from "@/lib/route";

export const PATCH = route<{ id: string }>("team:manage", async ({ member, params, request }) => {
  const { role } = roleSchema.parse(await request.json());
  const { team } = await getAuth();
  await team.setRole(member.id, params.id, role);
});

export const DELETE = route<{ id: string }>("team:manage", async ({ member, params }) => {
  const { team } = await getAuth();
  await team.remove(member.id, params.id);
});
