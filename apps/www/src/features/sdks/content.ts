import type { CopyState } from "@/shared/components/use-copy";
import type { Localized } from "@/shared/i18n";

import type { SdkId } from "./examples";

interface SdksContent {
  title: string;
  summary: string;
  requirements: Record<SdkId, string>;
  copy: Record<CopyState, string>;
  install: string;
  example: string;
}

export const content: Localized<SdksContent> = {
  es: {
    title: "Intégralo con TypeScript, Python o Go",
    summary:
      "Los tres SDK cubren todas las operaciones de la API, con errores tipados y reintentos solo cuando repetir la petición es seguro. En este ejemplo, cada RUC de la lista recibe su propio resultado, incluso el inválido.",
    requirements: {
      typescript: "Node.js 22 o superior, Bun, Deno",
      python: "3.10 o superior, síncrono y asyncio",
      go: "1.25 o superior, sin dependencias",
    },
    copy: {
      idle: "Copiar el comando de instalación",
      copied: "Copiado",
      failed: "No se pudo copiar",
    },
    install: "Instalar el SDK",
    example: "Ejemplo",
  },
  en: {
    title: "Build with TypeScript, Python or Go",
    summary:
      "All three SDKs cover every operation of the API, with typed errors and retries only when a request is safe to repeat. In this example each RUC in the list gets its own result, even the invalid one.",
    requirements: {
      typescript: "Node.js 22 or later, Bun, Deno",
      python: "3.10 or later, sync and asyncio",
      go: "1.25 or later, no dependencies",
    },
    copy: { idle: "Copy the install command", copied: "Copied", failed: "Could not copy" },
    install: "Install the SDK",
    example: "Example",
  },
};
