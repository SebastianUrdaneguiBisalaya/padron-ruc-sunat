import { roles } from "@peru-ruc-lookup/auth/roles";
import { z } from "zod";

/** Rows of each page of the lists. */
export const PAGE_SIZE = 20;

const role = z.enum(roles);

export const inviteSchema = z.object({ email: z.string().trim().max(254).pipe(z.email()), role });
export type Invite = z.infer<typeof inviteSchema>;

export const roleSchema = z.object({ role });

const memberSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  role,
  method: z.enum(["email", "google"]),
  configured: z.boolean(),
  blocked: z.boolean(),
  /** Active API keys, or null if the API did not answer. */
  keys: z.number().nullable(),
});
export type TeamMember = z.infer<typeof memberSchema>;

const invitationSchema = z.object({
  id: z.string(),
  email: z.string(),
  role,
  daysLeft: z.number(),
});
export type Invitation = z.infer<typeof invitationSchema>;

export const membersSchema = z.object({ total: z.number(), items: z.array(memberSchema) });
export const invitationsSchema = z.object({ total: z.number(), items: z.array(invitationSchema) });
