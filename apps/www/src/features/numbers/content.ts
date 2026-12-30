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
    title: "121.5 segundos para actualizar el padrón",
    chart: "Segundos por etapa de una sincronización completa con 4 parsers",
    stages: { download: "Descarga", verify: "Verificación", load: "Carga", index: "Índice" },
    disk: {
      title: "Lo que ocupa en tu disco",
      description:
        "Cada cuadrado son 10 MB. Una sincronización guarda ambas copias hasta el cambio y requiere unos 4.7 GB.",
    },
    files: { zip: "Zip de SUNAT", database: "SQLite, con índices" },
    method:
      "En el gráfico de tiempos cada cuadrado equivale a un segundo, salvo el último, que representa medio segundo. Se cargaron 18,611,597 filas con 4 parsers en un Apple M2 de 8 núcleos y 16 GiB, el 29 de diciembre de 2026, con la API ejecutándose directamente en macOS. La descarga depende de SUNAT y de tu red.",
  },
  en: {
    title: "121.5 seconds to refresh the registry",
    chart: "Seconds per stage of a full sync with 4 parser workers",
    stages: { download: "Download", verify: "Verify", load: "Load", index: "Index" },
    disk: {
      title: "What it does to your disk",
      description:
        "Each square is 10 MB. A sync keeps both copies until the switch, and needs about 4.7 GB.",
    },
    files: { zip: "Zip from SUNAT", database: "SQLite, indexed" },
    method:
      "In the timing chart, each full square represents one second and the final half square represents half a second. We loaded 18,611,597 rows with 4 parser workers on an Apple M2, 8 cores and 16 GiB, December 29, 2026, running the API directly on macOS. Download time depends on SUNAT and your network.",
  },
};
