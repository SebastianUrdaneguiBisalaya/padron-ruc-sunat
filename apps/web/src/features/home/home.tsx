import type { Lang } from "@peru-ruc-lookup/i18n";
import { homeTexts } from "@peru-ruc-lookup/i18n/web/home";

import { PageHeader } from "@/components/page-header";

export function Home({ lang }: { lang: Lang }) {
  const { title, description } = homeTexts[lang];
  return <PageHeader title={title} description={description} />;
}
