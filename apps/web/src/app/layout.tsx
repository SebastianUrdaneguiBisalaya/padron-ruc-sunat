import type { Metadata } from "next";
import { Geist_Mono, Instrument_Sans } from "next/font/google";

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

export const metadata: Metadata = {
  title: "Peruvian RUC Lookup",
  description: "Look up Peruvian taxpayers and manage the service.",
  // Each deployment is private to its team.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme changes the class of this element before React starts.
    <html
      lang="en"
      className={`${sans.variable} ${mono.variable} antialiased`}
      suppressHydrationWarning
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
