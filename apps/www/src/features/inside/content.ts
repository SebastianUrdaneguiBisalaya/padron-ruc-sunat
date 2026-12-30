import type { Localized } from "@/shared/i18n";

export interface DiagramLabels {
  daily: string;
  request: string;
  replaces: string;
  file: readonly [string, string];
  reader: readonly [string, string];
  parser: string;
  writer: readonly [string, string];
  newFile: readonly [string, string];
  liveFile: readonly [string, string];
  api: readonly [string, string];
  mcp: string;
}

interface InsideContent {
  title: string;
  description: string;
  labels: DiagramLabels;
  notes: readonly string[];
}

export const content: Localized<InsideContent> = {
  es: {
    title: "Dos caminos que se encuentran en un archivo",
    description:
      "Diagrama. Una vez al día, el archivo diario pasa por un lector, cuatro parsers y un solo escritor, que llena un archivo nuevo. En cada consulta, los SDK de TypeScript, Python y Go y el servidor MCP llaman a la API HTTP, que lee el archivo activo. El archivo nuevo reemplaza al activo cuando está completo.",
    labels: {
      daily: "Una vez al día",
      request: "En cada consulta",
      replaces: "Lo reemplaza entero",
      file: ["Archivo diario", "zip de 397 MB"],
      reader: ["Lector", "fila por fila"],
      parser: "Parser",
      writer: ["Escritor", "uno solo"],
      newFile: ["Archivo nuevo", "se verifica"],
      liveFile: ["Archivo activo", "SQLite"],
      api: ["API HTTP", "valida clave y permiso"],
      mcp: "Servidor MCP",
    },
    notes: [
      "SQLite acepta un solo escritor a la vez: los parsers trabajan en paralelo y un único escritor guarda lotes grandes. El padrón nunca se carga entero en memoria.",
      "El archivo nuevo debe terminar de cargar y pasar sus verificaciones antes de recibir consultas. Si algo falla, se descarta y el activo sigue en su lugar.",
      "Las claves de la API viven en otra base de datos, solo como hashes SHA-256, así que reemplazar el padrón nunca las toca.",
    ],
  },
  en: {
    title: "Two paths that meet at one file",
    description:
      "Diagram. Once a day, the daily file goes to a reader, four parsers and one writer, which fills a new file. On every request, the TypeScript, Python and Go SDKs and the MCP server call the HTTP API, which reads the live file. The new file replaces the live file once it is complete.",
    labels: {
      daily: "Once a day",
      request: "On every request",
      replaces: "Replaces it, whole",
      file: ["Daily file", "397 MB zip"],
      reader: ["Reader", "row by row"],
      parser: "Parser",
      writer: ["Writer", "only one"],
      newFile: ["New file", "then checked"],
      liveFile: ["Live file", "SQLite"],
      api: ["HTTP API", "checks key and scope"],
      mcp: "MCP server",
    },
    notes: [
      "SQLite accepts one writer at a time, so parsers run in parallel and a single writer commits large batches. The registry never sits in memory.",
      "The new file must finish loading and pass its checks before lookups switch to it. If anything fails, it is thrown away and the live file stays.",
      "API keys live in a separate database, stored only as SHA-256 digests, so replacing the registry never touches them.",
    ],
  },
};
