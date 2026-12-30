"use client";

import { themeTexts } from "@peru-ruc-lookup/i18n/web/theme";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

import { useLang } from "@/providers/lang-provider";

const themes = {
  light: { icon: Sun, next: "dark" },
  dark: { icon: Moon, next: "system" },
  system: { icon: Monitor, next: "light" },
} as const;

const subscribe = () => () => {};

/** Changes between the light, dark and system themes. */
export function ThemeSwitch() {
  const texts = themeTexts[useLang()];
  const { theme, setTheme } = useTheme();
  // Only the browser knows the theme, so the server and the first render show the default.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const current = mounted && (theme === "light" || theme === "dark") ? theme : "system";
  const { icon: Icon, next } = themes[current];
  const description = texts.change(texts.names[current], texts.names[next]);
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={description}
      title={description}
      onClick={() => setTheme(next)}
    >
      <Icon aria-hidden />
    </Button>
  );
}
