import type { ReactNode } from "react";

interface SectionProps {
  id: string;
  className?: string;
  children: ReactNode;
}

export const container = "mx-auto max-w-[1280px] px-[clamp(20px,6vw,80px)]";

export const headingStyles =
  "text-[clamp(27px,2.9vw,40px)] leading-[1.12] font-medium tracking-[-0.028em]";

export function Section({ id, className = "", children }: SectionProps) {
  return (
    <section
      id={id}
      className={`${container} scroll-mt-24 pt-[clamp(104px,11vw,152px)] ${className}`}
    >
      {children}
    </section>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  return <h2 className={`${headingStyles} max-w-[16em] text-balance`}>{children}</h2>;
}
