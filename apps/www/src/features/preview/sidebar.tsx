import type { Lang } from "@peru-ruc-lookup/i18n";
import { shellTexts } from "@peru-ruc-lookup/i18n/web/shell";
import { ChevronsUpDown, KeyRound, ListChecks, RefreshCw, Search, Users } from "lucide-react";

import { logoPath } from "@/shared/logo";

const sections = [
  { name: "taxpayers", icon: Search },
  { name: "bulk", icon: ListChecks },
  { name: "syncs", icon: RefreshCw },
  { name: "keys", icon: KeyRound },
  { name: "team", icon: Users },
] as const;

/**
 * The menu of the platform, as an administrator sees it. The component of `packages/ui` is not
 * used because it is fixed to the screen, takes a keyboard shortcut and writes a cookie.
 */
export function Sidebar({ lang }: { lang: Lang }) {
  const text = shellTexts[lang];
  return (
    <div className="hidden w-56 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground @3xl:flex">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <svg viewBox="0 0 4 4" shapeRendering="crispEdges" className="size-4 shrink-0">
          <path fill="currentColor" d={logoPath} />
        </svg>
        <span className="truncate text-sm font-semibold">{text.name}</span>
      </div>
      <ul className="flex-1 p-2">
        {sections.map(({ name, icon: Icon }) => (
          <li
            key={name}
            className={`flex h-8 items-center gap-2 p-2 text-xs ${name === "bulk" ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : ""}`}
          >
            <Icon className="size-4 shrink-0" />
            {text[name]}
          </li>
        ))}
      </ul>
      <div className="p-2">
        <div className="flex h-12 items-center gap-2 p-2 text-xs">
          <span className="grid min-w-0 flex-1">
            <span className="truncate font-medium">Lucía Andrade</span>
            <span className="truncate text-muted-foreground">lucia@example.com</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0" />
        </div>
      </div>
    </div>
  );
}
