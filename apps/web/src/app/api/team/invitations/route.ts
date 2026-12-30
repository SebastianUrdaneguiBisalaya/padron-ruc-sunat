import { langs } from "@peru-ruc-lookup/i18n";
import { z } from "zod";

import { PAGE_SIZE, inviteSchema } from "@/features/team/schemas";
import { getAuth } from "@/lib/auth";
import { pageOf, route } from "@/lib/route";

const bodySchema = inviteSchema.extend({ lang: z.enum(langs) });

export const GET = route("team:manage", async ({ request }) => {
  const { team } = await getAuth();
  return team.invitations(pageOf(request, PAGE_SIZE));
});

export const POST = route("team:manage", async ({ request }) => {
  const { email, role, lang } = bodySchema.parse(await request.json());
  const { team } = await getAuth();
  await team.invite(email, role, lang);
});
