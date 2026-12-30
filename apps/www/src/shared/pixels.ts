/** "field" fades at both edges; "edge" grows into a dark block below it. */
export type PixelShape = "field" | "edge";

export const GROUND = "#f6f6f6";

const INKS = [GROUND, "#dcdcdc", "#a8a8a8", "#4a4a4a", "#111111"] as const;

// Ordered dithering: each cell of an 8x8 tile switches to the next ink at its own level.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((value) => (value + 0.5) / 64);

function level(shape: PixelShape, u: number, v: number, time: number) {
  const wave = 0.13 * Math.sin(u * 7 + time * 0.5) + 0.08 * Math.sin(u * 15 - time * 0.36 + v * 3);
  return shape === "edge"
    ? v * 1.25 - 0.12 + wave * (1 - v)
    : Math.sin(Math.PI * v) * (0.42 + u * 0.78 + wave);
}

interface Pixel {
  shape: PixelShape;
  x: number;
  y: number;
  columns: number;
  rows: number;
  time: number;
  /** From 0, empty, to 1. */
  fill: number;
}

/** The colour of a square of the dithered pattern. */
export function inkAt({ shape, x, y, columns, rows, time, fill }: Pixel): string {
  if (shape === "edge" && y === rows - 1) return INKS[4];
  const amount = Math.max(0, Math.min(1, level(shape, x / columns, y / (rows - 1), time)));
  const ink = amount * fill * 4;
  const threshold = BAYER[(y % 8) * 8 + (x % 8)] ?? 0;
  return INKS[Math.floor(ink) + (ink % 1 > threshold ? 1 : 0)] ?? INKS[4];
}
