const base =
  "inline-flex h-12 items-center justify-center gap-3 px-5 text-[15px] transition-colors duration-200 cursor-pointer";

export const buttonStyles = {
  solid: `${base} bg-ink text-white hover:bg-[#3d3d3d]`,
  outline: `${base} bg-white text-ink shadow-hairline hover:bg-tint`,
  /** For the dark ground of the footer. */
  inverted: `${base} bg-white text-ink hover:bg-[#d4d4d4]`,
  invertedOutline: `${base} text-white shadow-[inset_0_0_0_1px_#5a5a5a] hover:bg-[#2a2a2a]`,
} as const;
