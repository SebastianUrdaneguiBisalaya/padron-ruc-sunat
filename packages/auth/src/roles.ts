/** What a member may do. They are the scopes of the API keys, from least to most. */
export const roles = ["read", "write", "admin"] as const;

export type Role = (typeof roles)[number];

/** Whether a role includes what another one allows. */
export function includesRole(role: Role, needed: Role): boolean {
  return roles.indexOf(role) >= roles.indexOf(needed);
}

/** The role that each action needs. It is the only place that says who can do what. */
const permissions = {
  /** Use the platform: look up taxpayers and manage the own keys. */
  "platform:use": "read",
  "registry:sync": "write",
  "registry:schedule": "admin",
  "team:manage": "admin",
  /** See and manage the keys of everyone, and their usage. */
  "keys:manage-all": "admin",
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof permissions;

export function can(role: Role, permission: Permission): boolean {
  return includesRole(role, permissions[permission]);
}
