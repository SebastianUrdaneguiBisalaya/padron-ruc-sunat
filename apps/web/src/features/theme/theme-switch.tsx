"use client";

import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const themes = {
  light: { label: "Light theme", icon: Sun, next: "dark" },
  dark: { label: "Dark theme", icon: Moon, next: "system" },
  system: { label: "System theme", icon: Monitor, next: "light" },
} as const;

const subscribe = () => () => {};

/** Changes between the light, dark and system themes. */
export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  // Only the browser knows the theme, so the server and the first render show the default.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const current = mounted && (theme === "light" || theme === "dark") ? theme : "system";
  const { label, icon: Icon, next } = themes[current];
  const description = `${label}. Change to ${themes[next].label.toLowerCase()}.`;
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
