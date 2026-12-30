"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

interface RevealProps {
  /**
   * "wipe" uncovers the row from the left; "count" lights the squares one by one; "conversation"
   * shows the parts of each turn in order.
   */
  effect: "wipe" | "count" | "conversation";
  className: string;
  children: ReactNode;
}

/** Shows the first frame at once and waits, so that nothing disappears when it starts. */
function prepare(element: HTMLElement, effect: RevealProps["effect"]): gsap.core.Tween {
  if (effect === "conversation") {
    return gsap.from(element.querySelectorAll(":scope > * > *"), {
      paused: true,
      opacity: 0,
      y: 6,
      duration: 0.35,
      stagger: 0.55,
      clearProps: "opacity,transform",
    });
  }
  if (effect === "wipe") {
    return gsap.fromTo(
      element,
      { clipPath: "inset(0 68% 0 0)" },
      {
        paused: true,
        clipPath: "inset(0 0% 0 0)",
        duration: 1.4,
        ease: "steps(24)",
        clearProps: "clipPath",
      },
    );
  }
  return gsap.fromTo(
    element.children,
    { opacity: 0.12 },
    { paused: true, opacity: 1, duration: 0.01, stagger: 0.016, clearProps: "opacity" },
  );
}

/** Animates its content once, the first time it is on screen. */
export function Reveal({ effect, className, children }: RevealProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const animation = prepare(element, effect);
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          animation.play();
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
