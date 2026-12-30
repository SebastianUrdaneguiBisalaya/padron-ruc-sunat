"use client";

import type { Member } from "@peru-ruc-lookup/auth";
import { signOut } from "@peru-ruc-lookup/auth/client";
import { isLang, langNames, langs } from "@peru-ruc-lookup/i18n";
import { shellTexts } from "@peru-ruc-lookup/i18n/web/shell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@peru-ruc-lookup/ui/components/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@peru-ruc-lookup/ui/components/sidebar";
import { useMutation } from "@tanstack/react-query";
import { ChevronsUpDown, LogOut } from "lucide-react";
import { useTheme } from "next-themes";

import { useLang, useSetLang } from "@/providers/lang-provider";

const themes = ["light", "dark", "system"] as const;

/** Who is signed in, their language and theme, and the way out. */
export function AccountMenu({ member }: { member: Member }) {
  const lang = useLang();
  const setLang = useSetLang();
  const texts = shellTexts[lang];
  const { theme, setTheme } = useTheme();
  const leave = useMutation({
    mutationFn: signOut,
    // A full load, so that no data of the session stays in memory.
    onSuccess: () => window.location.assign(`/sign-in?lang=${lang}`),
  });
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" />}>
            <span className="grid min-w-0 flex-1 text-left">
              {member.name && <span className="truncate font-medium">{member.name}</span>}
              <span className="truncate text-muted-foreground">{member.email}</span>
            </span>
            <ChevronsUpDown aria-label={texts.account} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top">
            <DropdownMenuRadioGroup
              value={lang}
              onValueChange={(value) => isLang(value) && setLang(value)}
            >
              <DropdownMenuLabel>{texts.language}</DropdownMenuLabel>
              {langs.map((each) => (
                <DropdownMenuRadioItem key={each} value={each} lang={each}>
                  {langNames[each]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuLabel>{texts.theme}</DropdownMenuLabel>
              {themes.map((each) => (
                <DropdownMenuRadioItem key={each} value={each}>
                  {texts.themes[each]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={leave.isPending} onClick={() => leave.mutate()}>
                <LogOut aria-hidden />
                {texts.signOut}
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
