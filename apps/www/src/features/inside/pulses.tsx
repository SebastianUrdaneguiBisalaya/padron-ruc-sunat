"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

const PULSE_SECONDS = 0.7;
const PULSE_LENGTH = 10;

const diagrams = [
  { name: "wide", query: "(min-width: 1280px)" },
  { name: "tall", query: "(max-width: 1279.98px)" },
] as const;

function buildTimeline(paths: Iterable<SVGPathElement>) {
  const timeline = gsap.timeline({ repeat: -1, repeatDelay: 1, paused: true });
  for (const path of paths) {
    const length = path.getTotalLength();
    const start = Number(path.dataset["pulse"]);
    const steps = Math.max(6, Math.round(length / PULSE_LENGTH));
    timeline
      .set(
        path,
        {
          opacity: 1,
          strokeDasharray: `${PULSE_LENGTH} ${length + 40}`,
          strokeDashoffset: PULSE_LENGTH,
        },
        start,
      )
      .to(
        path,
        { strokeDashoffset: -length, duration: PULSE_SECONDS, ease: `steps(${steps})` },
        start,
      )
      .set(path, { opacity: 0 }, start + PULSE_SECONDS);
  }
  return timeline;
}

/** Sends pulses along the lines of the diagram that fits the screen, while it is visible. */
export function Pulses({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    const media = gsap.matchMedia();
    for (const { name, query } of diagrams) {
      media.add(`${query} and (prefers-reduced-motion: no-preference)`, () => {
        const timeline = buildTimeline(
          root.querySelectorAll<SVGPathElement>(`[data-diagram="${name}"] [data-pulse]`),
        );
        const observer = new IntersectionObserver(
          ([entry]) => timeline.paused(!entry?.isIntersecting),
          { threshold: 0.15 },
        );
        observer.observe(root);
        return () => observer.disconnect();
      });
    }
    return () => media.revert();
  }, []);

  return (
    <div ref={ref} role="img" aria-label={label} className="mt-16 text-[15px] leading-5">
      {children}
    </div>
  );
}
