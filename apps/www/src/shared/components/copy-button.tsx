"use client";

import { Check, Copy } from "lucide-react";

import { useCopy } from "@/shared/components/use-copy";
import type { CopyState } from "@/shared/components/use-copy";

interface CopyButtonProps {
  text: string;
  labels: Record<CopyState, string>;
  className: string;
  /** Shows only the icon; the label is still read by screen readers. */
  iconOnly?: boolean;
}

const icon =
  "absolute inset-0 size-[18px] transition duration-300 ease-out motion-reduce:transition-none";

export function CopyButton({ text, labels, className, iconOnly = false }: CopyButtonProps) {
  const { state, copy } = useCopy(text);
  const copied = state === "copied";
  return (
    <button type="button" onClick={copy} className={className}>
      <span aria-hidden="true" className="relative size-[18px] flex-none">
        <Copy strokeWidth={1.75} className={`${icon} ${copied ? "scale-60 opacity-0" : ""}`} />
        <Check strokeWidth={1.75} className={`${icon} ${copied ? "" : "scale-60 opacity-0"}`} />
      </span>
      <span aria-live="polite" className={iconOnly ? "sr-only" : undefined}>
        {labels[state]}
      </span>
    </button>
  );
}
