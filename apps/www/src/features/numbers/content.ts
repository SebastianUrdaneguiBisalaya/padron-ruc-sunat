import type { Localized } from "@/shared/i18n";

import type { FileId, StageId } from "./measurements";

interface NumbersContent {
  title: string;
  chart: string;
  stages: Record<StageId, string>;
  disk: { title: string; description: string };
  files: Record<FileId, string>;
  method: string;
}

export const content: Localized<NumbersContent> = {
  es: {
    title: "Una sincronización completa son 93 cuadrados. Cada uno es un segundo.",
    chart: "Segundos por etapa de una sincronización completa con 4 parsers",
    stages: { download: "Descarga", verify: "Verificación", load: "Carga", index: "Índice" },
    disk: {
      title: "Lo que ocupa en tu disco",
      description:
        "Cada cuadrado son 10 MB. Una sincronización guarda ambas copias hasta el cambio y llega a 4.3 GB.",
    },
    files: { zip: "Zip de SUNAT", text: "El texto que contiene", database: "SQLite, con índice" },
    method:
      "18,608,609 filas con 4 parsers en un Apple M2 de 8 núcleos y 16 GiB, el 29 de diciembre de 2026, con la API ejecutándose directamente en macOS. La descarga depende de SUNAT y de tu red.",
  },
  en: {
    title: "A full sync takes 93 squares. Each one is a second.",
    chart: "Seconds per stage of a full sync with 4 parser workers",
    stages: { download: "Download", verify: "Verify", load: "Load", index: "Index" },
    disk: {
      title: "What it does to your disk",
      description:
        "Each square is 10 MB. A sync keeps both copies until the switch, and peaks at 4.3 GB.",
    },
    files: { zip: "Zip from SUNAT", text: "Text inside it", database: "SQLite, indexed" },
    method:
      "18,608,609 rows with 4 parser workers on an Apple M2, 8 cores and 16 GiB, December 29, 2026, running the API directly on macOS. Download time depends on SUNAT and your network.",
  },
};
