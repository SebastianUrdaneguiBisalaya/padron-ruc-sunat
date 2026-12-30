"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface RevealProps {
  /** "wipe" uncovers the row from the left; "count" lights the squares one by one. */
  effect: "wipe" | "count" | "conversation";
  className: string;
  children: ReactNode;
}

function play(element: HTMLElement, effect: RevealProps["effect"]) {
  if (effect === "conversation") {
    gsap.from(element.querySelectorAll(":scope > div > *"), {
      opacity: 0,
      y: 6,
      duration: 0.35,
      stagger: 0.55,
      clearProps: "opacity,transform",
    });
    return;
  }
  if (effect === "wipe") {
    gsap.fromTo(
      element,
      { clipPath: "inset(0 68% 0 0)" },
      { clipPath: "inset(0 0% 0 0)", duration: 1.4, ease: "steps(24)", clearProps: "clipPath" },
    );
    return;
  }
  gsap.fromTo(
    element.children,
    { opacity: 0.12 },
    { opacity: 1, duration: 0.01, stagger: 0.016, clearProps: "opacity" },
  );
}

/** Animates its content once, the first time it is on screen. */
export function Reveal({ effect, className, children }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", (context) => {
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          context.add(() => play(element, effect));
        },
        { threshold: 0.15 },
      );
      observer.observe(element);
      return () => observer.disconnect();
    });
    return () => media.revert();
  }, [effect]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
