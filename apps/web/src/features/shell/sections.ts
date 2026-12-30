import type { Permission } from "@peru-ruc-lookup/auth/roles";
import { RefreshCw, KeyRound, ListChecks, Search, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Section {
  path: string;
  name: "taxpayers" | "bulk" | "keys" | "team" | "syncs";
  icon: LucideIcon;
  /** What a member needs to see it. The page checks it again on the server. */
  permission: Permission;
}

/** The pages of the menu, in order. Each one has its name in the texts of the shell. */
export const sections: Section[] = [
  { path: "/", name: "taxpayers", icon: Search, permission: "platform:use" },
  { path: "/bulk", name: "bulk", icon: ListChecks, permission: "platform:use" },
  { path: "/syncs", name: "syncs", icon: RefreshCw, permission: "platform:use" },
  { path: "/keys", name: "keys", icon: KeyRound, permission: "platform:use" },
  { path: "/team", name: "team", icon: Users, permission: "team:manage" },
];
