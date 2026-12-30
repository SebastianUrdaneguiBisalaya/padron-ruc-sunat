import { isLang } from "@peru-ruc-lookup/i18n";
import { shellTexts } from "@peru-ruc-lookup/i18n/web/shell";
import { TooltipProvider } from "@peru-ruc-lookup/ui/components/tooltip";
import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { NuqsAdapter } from "nuqs/adapters/next/app";

import { LangProvider } from "@/providers/lang-provider";
import { QueryProvider } from "@/providers/query-provider";
import { ThemeProvider } from "@/providers/theme-provider";

import "@peru-ruc-lookup/ui/styles/globals.css";

const sans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

const mono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const { name: title, description } = shellTexts[lang];
  return {
    title,
    description,
    // Each deployment is private to its team.
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const nonce = (await headers()).get("x-nonce");
  return (
    // The theme changes the class of this element before React starts.
    <html
      lang={lang}
      className={`${sans.variable} ${mono.variable} antialiased`}
      suppressHydrationWarning
    >
      <body>
        <NuqsAdapter>
          <LangProvider lang={lang}>
            <ThemeProvider {...(nonce && { nonce })}>
              <TooltipProvider>
                <QueryProvider>{children}</QueryProvider>
              </TooltipProvider>
            </ThemeProvider>
          </LangProvider>
        </NuqsAdapter>
      </body>
    </html>
  );
}
