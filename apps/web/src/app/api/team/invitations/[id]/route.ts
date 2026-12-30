import { getAuth } from "@/lib/auth";
import { route } from "@/lib/route";

export const DELETE = route<{ id: string }>("team:manage", async ({ params }) => {
  const { team } = await getAuth();
  team.cancelInvitation(params.id);
});
