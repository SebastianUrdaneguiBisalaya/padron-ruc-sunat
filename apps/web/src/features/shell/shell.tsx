import type { Member } from "@peru-ruc-lookup/auth";
import type { Lang } from "@peru-ruc-lookup/i18n";
import { shellTexts } from "@peru-ruc-lookup/i18n/web/shell";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@peru-ruc-lookup/ui/components/sidebar";
import type { CSSProperties, ReactNode } from "react";

import { AppSidebar } from "./app-sidebar";

const width = { "--sidebar-width": "14rem" } as CSSProperties;

interface ShellProps {
  lang: Lang;
  member: Member;
  children: ReactNode;
}

/** What every page has around it once the person is signed in. */
export function Shell({ lang, member, children }: ShellProps) {
  return (
    // Always open on a computer, where nothing else could open it again.
    <SidebarProvider open style={width}>
      <AppSidebar member={member} />
      <SidebarInset className="min-w-0">
        <header className="flex h-14 items-center border-b px-4 md:hidden">
          <SidebarTrigger aria-label={shellTexts[lang].menu} />
        </header>
        <div className="flex flex-1 flex-col gap-6 p-4 md:p-8">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
