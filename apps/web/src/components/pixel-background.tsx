"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef } from "react";

import { inkAt } from "@/utils/pixels";

const FRAME = 140;
const PHONE = 700;

function paint(canvas: HTMLCanvasElement, time: number) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const { clientWidth: width, clientHeight: height } = canvas;
  const size = width < PHONE ? 10 : 16;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  context.clearRect(0, 0, width, height);
  // The colour of the text of the theme, more or less transparent.
  context.fillStyle = getComputedStyle(canvas).color;
  for (let row = 0; row * size < height; row += 1) {
    for (let column = 0; column * size < width; column += 1) {
      const ink = inkAt(column, row, { width, height, size }, time);
      if (ink === 0) continue;
      context.globalAlpha = ink;
      context.fillRect(column * size, row * size, size, size);
    }
  }
  context.globalAlpha = 1;
}

/** Squares that move around the block in the centre. They stay still for people who ask for less motion. */
export function PixelBackground() {
  const { resolvedTheme } = useTheme();
  // Another theme has another colour, so the canvas starts again.
  return <Pixels key={resolvedTheme} />;
}

function Pixels() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let time = 3;
    let timer: ReturnType<typeof setInterval> | undefined;

    const start = () => {
      clearInterval(timer);
      paint(canvas, time);
      if (still.matches) return;
      timer = setInterval(() => {
        time += FRAME / 1000;
        paint(canvas, time);
      }, FRAME);
    };
    const resize = new ResizeObserver(() => paint(canvas, time));

    start();
    resize.observe(canvas);
    still.addEventListener("change", start);
    return () => {
      clearInterval(timer);
      resize.disconnect();
      still.removeEventListener("change", start);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="fixed inset-0 -z-10 size-full text-foreground [image-rendering:pixelated]"
    />
  );
}
