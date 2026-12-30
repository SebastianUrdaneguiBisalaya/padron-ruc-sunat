import { ImageResponse } from "next/og";

import { content } from "@/features/hero/content";
import { defaultLang, isLang, langs } from "@/shared/i18n";
import { logoPath } from "@/shared/logo";
import { GROUND, inkAt } from "@/shared/pixels";
import { siteName } from "@/shared/seo";

const WIDTH = 1200;
const HEIGHT = 630;
const PIXEL = 24;
const COLUMNS = WIDTH / PIXEL;
const ROWS = 9;

export const size = { width: WIDTH, height: HEIGHT };
export const contentType = "image/png";
export const alt = siteName;

export function generateStaticParams() {
  return langs.map((lang) => ({ lang }));
}

/** Instrument Sans as TrueType, the format that ImageResponse reads. */
async function loadFont() {
  const css = await fetch("https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@500");
  const url = /src: url\((?<url>[^)]+)\) format\('truetype'\)/.exec(await css.text())?.groups?.[
    "url"
  ];
  if (!url) throw new Error("Google Fonts returned no TrueType file for Instrument Sans");
  const font = await fetch(url);
  return font.arrayBuffer();
}

function pixels() {
  const squares = Array.from({ length: COLUMNS * ROWS }, (_, index) => {
    const x = index % COLUMNS;
    const y = Math.floor(index / COLUMNS);
    const ink = inkAt({ shape: "edge", x, y, columns: COLUMNS, rows: ROWS, time: 3, fill: 1 });
    return `<path fill="${ink}" d="M${x} ${y}h1v1h-1z"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${ROWS * PIXEL}" viewBox="0 0 ${COLUMNS} ${ROWS}" shape-rendering="crispEdges">${squares.join("")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export default async function OpenGraphImage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  const { title } = content[isLang(lang) ? lang : defaultLang];
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: GROUND,
        color: "#111111",
        fontFamily: "Instrument Sans",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", padding: "64px 72px 0" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 32 }}>
          <svg width="40" height="40" viewBox="0 0 4 4" fill="#111111">
            <path d={logoPath} />
          </svg>
          {siteName}
        </div>
        <div
          style={{
            marginTop: 48,
            maxWidth: 960,
            fontSize: 80,
            lineHeight: 1.05,
            letterSpacing: -3,
          }}
        >
          {title}
        </div>
      </div>
      {/* next/image does not work inside a generated image. */}
      {/* oxlint-disable-next-line nextjs/no-img-element */}
      <img src={pixels()} alt="" width={WIDTH} height={ROWS * PIXEL} />
    </div>,
    {
      ...size,
      fonts: [{ name: "Instrument Sans", data: await loadFont(), weight: 500 }],
    },
  );
}
