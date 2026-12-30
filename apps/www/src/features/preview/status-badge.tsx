import { Badge } from "@peru-ruc-lookup/ui/components/badge";

import type { Outcome } from "./rows";

// The same states and colours as the web platform.
const tones = {
  success: { badge: "bg-status-success-soft text-status-success", mark: "bg-status-success-mark" },
  warning: { badge: "bg-status-warning-soft text-status-warning", mark: "bg-status-warning-mark" },
  problem: { badge: "bg-status-problem-soft text-status-problem", mark: "bg-status-problem-mark" },
  neutral: { badge: "bg-status-neutral-soft text-status-neutral", mark: "bg-status-neutral-mark" },
} as const;

type Tone = keyof typeof tones;

export const outcomeTones: Record<Outcome, Tone> = {
  found: "success",
  not_found: "warning",
  invalid: "problem",
};

const valueTones: Record<string, Tone> = {
  ACTIVO: "success",
  "SUSPENSION TEMPORAL": "warning",
  "BAJA DEFINITIVA": "problem",
  "BAJA DE OFICIO": "problem",
  PENDIENTE: "warning",
  "NO HALLADO": "warning",
  "NO HABIDO": "problem",
};

export function StatusBadge({ tone, children }: { tone: Tone; children: string }) {
  const { badge, mark } = tones[tone];
  return (
    <Badge className={`gap-1.5 font-normal ${badge}`}>
      <span className={`size-1.5 ${mark}`} />
      {children}
    </Badge>
  );
}

/** A status or a condition of SUNAT, or a dash when there is none. */
export function Value({ value }: { value: string | undefined }) {
  return value ? <StatusBadge tone={valueTones[value] ?? "neutral"}>{value}</StatusBadge> : "—";
}
