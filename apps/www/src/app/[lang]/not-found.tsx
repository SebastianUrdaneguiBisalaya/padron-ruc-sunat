import type { Metadata } from "next";

import { content } from "@/features/not-found/content";
import { defaultLang, isLang } from "@/shared/i18n";

export { NotFound as default } from "@/features/not-found/not-found";

/** The page exports it too: Next.js reads this one for the HTML, and that one in the browser. */
export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const { title, summary: description } = content[isLang(lang) ? lang : defaultLang];
  return { title, description, alternates: null };
}
