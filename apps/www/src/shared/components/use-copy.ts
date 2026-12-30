"use client";

import { useEffect, useRef, useState } from "react";

const RESET_AFTER_MS = 1800;

export type CopyState = "idle" | "copied" | "failed";

/** Copies a text and goes back to "idle" by itself. */
export function useCopy(text: string) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    let result: CopyState = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      result = "failed";
    }
    setState(result);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), RESET_AFTER_MS);
  };

  return { state, copy };
}
