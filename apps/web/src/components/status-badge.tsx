import { Badge } from "@peru-ruc-lookup/ui/components/badge";
import type { ReactNode } from "react";

const tones = {
  success: { badge: "bg-status-success-soft text-status-success", mark: "bg-status-success-mark" },
  progress: {
    badge: "bg-status-progress-soft text-status-progress",
    mark: "bg-status-progress-mark",
  },
  warning: { badge: "bg-status-warning-soft text-status-warning", mark: "bg-status-warning-mark" },
  problem: { badge: "bg-status-problem-soft text-status-problem", mark: "bg-status-problem-mark" },
  neutral: { badge: "bg-status-neutral-soft text-status-neutral", mark: "bg-status-neutral-mark" },
} as const;

export type Tone = keyof typeof tones;

/** A state, with its text and a square of its colour. */
export function StatusBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const { badge, mark } = tones[tone];
  return (
    <Badge className={`gap-1.5 font-normal ${badge}`}>
      <span aria-hidden className={`size-1.5 ${mark}`} />
      {children}
    </Badge>
  );
}
