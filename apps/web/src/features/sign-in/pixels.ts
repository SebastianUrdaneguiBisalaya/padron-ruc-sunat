/** How much of the text colour each ink has, from none. */
const INKS = [0, 0.03, 0.06, 0.1, 0.17] as const;

/** Half of the area around the form that stays calm. */
const CALM = { x: 300, y: 290 };

// Ordered dithering: each cell of an 8x8 tile switches to the next ink at its own level.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((value) => (value + 0.5) / 64);

export interface Area {
  width: number;
  height: number;
  /** Side of each square. */
  size: number;
}

/** The opacity of a square. It grows with the distance to the form in the centre. */
export function inkAt(column: number, row: number, area: Area, time: number): number {
  const { width, height, size } = area;
  const x = column * size;
  const y = row * size;
  const distance = Math.hypot(
    Math.max(0, Math.abs(x - width / 2) - CALM.x) / (width / 2),
    Math.max(0, Math.abs(y - height / 2) - CALM.y) / (height / 2),
  );
  const u = x / width;
  const v = y / height;
  const wave = 0.13 * Math.sin(u * 7 + time * 0.5) + 0.08 * Math.sin(u * 15 - time * 0.36 + v * 5);
  const amount = distance * 0.85 + wave * Math.min(1, distance * 3);
  const ink = Math.max(0, Math.min(1, amount)) * (INKS.length - 1);
  const threshold = BAYER[(row % 8) * 8 + (column % 8)] ?? 0;
  return INKS[Math.floor(ink) + (ink % 1 > threshold ? 1 : 0)] ?? 0;
}
