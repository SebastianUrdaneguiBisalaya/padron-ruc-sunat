"use client";

import type { Member } from "@peru-ruc-lookup/auth";
import { can } from "@peru-ruc-lookup/auth/roles";
import { shellTexts } from "@peru-ruc-lookup/i18n/web/shell";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@peru-ruc-lookup/ui/components/sidebar";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/logo";
import { useLang } from "@/providers/lang-provider";

import { AccountMenu } from "./account-menu";
import { sections } from "./sections";

/** The sections of the platform and the account. On phones it opens over the page. */
export function AppSidebar({ member }: { member: Member }) {
  const lang = useLang();
  const texts = shellTexts[lang];
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const visible = sections.filter(({ permission }) => can(member.role, permission));
  return (
    <Sidebar>
      <SidebarHeader className="h-14 flex-row items-center gap-2.5 px-4">
        <Logo className="size-4 shrink-0" />
        <span className="truncate text-sm font-semibold">{texts.name}</span>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <nav aria-label={texts.menu}>
            <SidebarMenu>
              {visible.map(({ path, name, icon: Icon }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton
                    isActive={pathname === path}
                    render={
                      <Link href={`${path}?lang=${lang}`} onClick={() => setOpenMobile(false)} />
                    }
                  >
                    <Icon aria-hidden />
                    <span>{texts[name]}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </nav>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <AccountMenu member={member} />
      </SidebarFooter>
    </Sidebar>
  );
}
