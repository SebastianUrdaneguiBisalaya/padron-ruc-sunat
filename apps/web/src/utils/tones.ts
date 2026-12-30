import type { Tone } from "@/components/status-badge";

type Rule = [prefix: string, tone: Tone];

// SUNAT cuts the values to 20 characters and has no closed list, so they are read by their start.
const statuses: Rule[] = [
  ["ACTIVO", "success"],
  ["SUSPENSION", "warning"],
  ["BAJA", "problem"],
  ["ANUL", "problem"],
  ["INHABILITADO", "problem"],
];

const conditions: Rule[] = [
  ["PENDIENTE", "warning"],
  ["NO HALLADO", "warning"],
  ["NO HABIDO", "problem"],
];

/** An unknown value is neutral. */
const find = (rules: Rule[], value: string): Tone =>
  rules.find(([prefix]) => value.startsWith(prefix))?.[1] ?? "neutral";

export const statusTone = (status: string) => find(statuses, status);
export const conditionTone = (condition: string) => find(conditions, condition);
