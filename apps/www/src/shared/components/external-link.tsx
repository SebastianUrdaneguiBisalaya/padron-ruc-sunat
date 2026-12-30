import type { ReactNode } from "react";

import type { Lang, Localized } from "@/shared/i18n";

const notice: Localized<string> = {
  es: "(abre en una pestaña nueva)",
  en: "(opens in a new tab)",
};

interface ExternalLinkProps {
  href: string;
  lang: Lang;
  className?: string;
  children: ReactNode;
}

export function ExternalLink({ href, lang, className, children }: ExternalLinkProps) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="sr-only"> {notice[lang]}</span>
    </a>
  );
}
