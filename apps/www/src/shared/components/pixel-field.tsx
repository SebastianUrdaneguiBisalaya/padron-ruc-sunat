"use client";

import { gsap } from "gsap";
import { useEffect, useRef } from "react";

import { GROUND, inkAt } from "@/shared/pixels";
import type { PixelShape } from "@/shared/pixels";

interface PixelFieldProps {
  shape: PixelShape;
  className: string;
}

const FRAME_SECONDS = 0.14;
const STILL_TIME = 3;

function paint(canvas: HTMLCanvasElement, shape: PixelShape, time: number, fill: number) {
  const context = canvas.getContext("2d");
  if (!context) return;

  const { clientWidth: width, clientHeight: height } = canvas;
  const density = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * density)) {
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
  }

  const size = width < 700 ? 10 : 16;
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  context.setTransform(density, 0, 0, density, 0, 0);
  context.fillStyle = GROUND;
  context.fillRect(0, 0, width, height);

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const ink = inkAt({ shape, x, y, columns, rows, time, fill });
      if (ink === GROUND) continue;
      context.fillStyle = ink;
      context.fillRect(x * size, y * size, size, size);
    }
  }
}

export function PixelField({ shape, className }: PixelFieldProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    const current = { time: STILL_TIME, fill: 1 };
    const repaint = () => paint(canvas, shape, current.time, current.fill);
    const resize = new ResizeObserver(repaint);
    resize.observe(canvas);

    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      if (shape === "field") {
        gsap.fromTo(current, { fill: 0 }, { fill: 1, duration: 1.8, ease: "steps(14)" });
      }

      let visible = false;
      let last = 0;
      const tick = (time: number) => {
        if (!visible || time - last < FRAME_SECONDS) return;
        last = time;
        current.time = time;
        repaint();
      };
      gsap.ticker.add(tick);
      const observer = new IntersectionObserver(([entry]) => {
        visible = entry?.isIntersecting ?? false;
      });
      observer.observe(canvas);

      return () => {
        gsap.ticker.remove(tick);
        observer.disconnect();
        current.time = STILL_TIME;
        current.fill = 1;
        repaint();
      };
    });

    return () => {
      media.revert();
      resize.disconnect();
    };
  }, [shape]);

  return <canvas ref={ref} aria-hidden="true" className={`block w-full ${className}`} />;
}
