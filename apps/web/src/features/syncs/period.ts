import { toDate } from "@/utils/day";

/** The days of the filter. A link can have anything, and what is not a period is left out. */
export function periodOf(from: string, to: string) {
  const start = toDate(from) ? from : "";
  const end = toDate(to) && to >= start ? to : "";
  return { from: start, to: end };
}

/** How long a sync took, such as `5 min 12 s`. The units are the same in every language. */
export function durationOf(start: string, end: string): string {
  const total = Math.floor((Date.parse(end) - Date.parse(start)) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  return [
    ...(hours ? [`${hours} h`] : []),
    ...(total >= 60 ? [`${minutes} min`] : []),
    `${total % 60} s`,
  ].join(" ");
}
