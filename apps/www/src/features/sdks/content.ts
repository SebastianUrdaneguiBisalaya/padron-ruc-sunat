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
    title: "Consulta por lotes en TypeScript, Python y Go",
    summary:
      "Cada RUC tiene su propio resultado, incluso si es inválido. Los SDK ofrecen errores tipados y reintentos automáticos solo cuando repetir la petición es seguro.",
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
    title: "Batch lookups in TypeScript, Python and Go",
    summary:
      "Each RUC gets a result, even an invalid one. The SDKs return typed errors and only retry requests that are safe to repeat.",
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
