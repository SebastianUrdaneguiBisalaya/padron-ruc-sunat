/** What a member may do. They are the scopes of the API keys, from least to most. */
export const roles = ["read", "write", "admin"] as const;

export type Role = (typeof roles)[number];

/** Whether a role includes what another one allows. */
export function includesRole(role: Role, needed: Role): boolean {
  return roles.indexOf(role) >= roles.indexOf(needed);
}
