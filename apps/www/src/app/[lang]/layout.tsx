import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Mono, Instrument_Sans } from "next/font/google";

import { defaultLang, isLang, langs } from "@/shared/i18n";
import { buildMetadata } from "@/shared/seo";

import "../globals.css";

const instrument = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin"],
});

const atkinson = Atkinson_Hyperlegible_Mono({
  variable: "--font-atkinson",
  subsets: ["latin"],
});

export const viewport: Viewport = { themeColor: "#f6f6f6", colorScheme: "light" };

export const dynamicParams = false;

export function generateStaticParams() {
  return langs.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  return buildMetadata(isLang(lang) ? lang : defaultLang);
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  return (
    <html
      lang={lang}
      data-scroll-behavior="smooth"
      className={`${instrument.variable} ${atkinson.variable} antialiased`}
    >
      <body className="font-sans text-base leading-normal">{children}</body>
    </html>
  );
}
