import type { ReactNode } from "react";

import { PixelBackground } from "./pixel-background";

interface PixelPageProps {
  /** The controls of the corner, such as the language and the theme. */
  controls: ReactNode;
  children: ReactNode;
}

/** A page outside the menu: a small block in the centre, with squares that move around it. */
export function PixelPage({ controls, children }: PixelPageProps) {
  return (
    <div className="isolate grid min-h-dvh place-items-center px-4 py-18">
      <PixelBackground />
      <header className="absolute top-4 right-4 flex gap-1 bg-background">{controls}</header>
      <main className="w-full max-w-76">{children}</main>
    </div>
  );
}
