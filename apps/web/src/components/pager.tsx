"use client";

import { formatNumber } from "@peru-ruc-lookup/i18n";
import { tableTexts } from "@peru-ruc-lookup/i18n/web/table";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect } from "react";

import { useLang } from "@/providers/lang-provider";

interface PagerProps {
  page: number;
  /** Rows of each page. */
  size: number;
  total: number;
  onPage: (page: number) => void;
}

/** Moves between the pages of a list. A page that no longer exists goes to the last one. */
export function Pager({ page, size, total, onPage }: PagerProps) {
  const lang = useLang();
  const texts = tableTexts[lang];
  const pages = Math.max(1, Math.ceil(total / size));

  useEffect(() => {
    if (page > pages) onPage(pages);
  }, [page, pages, onPage]);

  if (total === 0) return null;
  const format = (value: number) => formatNumber(lang, value);
  const first = (page - 1) * size + 1;
  return (
    <nav
      aria-label={texts.pages}
      className="flex items-center justify-between gap-4 text-xs text-muted-foreground"
    >
      <span>{texts.range(format(first), format(Math.min(page * size, total)), format(total))}</span>
      <div className="flex items-center gap-2">
        <span>{texts.page(format(page), format(pages))}</span>
        <Button
          variant="outline"
          size="icon"
          aria-label={texts.previous}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label={texts.next}
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </nav>
  );
}
