import type { CopyState } from "@/shared/components/use-copy";
import type { Localized } from "@/shared/i18n";

interface DockerContent {
  title: string;
  requirements: string;
  copy: Record<CopyState, string>;
  commandsLabel: string;
  commands: string;
}

function commands(steps: readonly [string, string, string, string]) {
  const [configuration, adminKey, start, lookup] = steps;
  return `# ${configuration}
repo=SebastianUrdaneguiBisalaya/peru-ruc-lookup/main
curl -fsSLO https://raw.githubusercontent.com/$repo/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/$repo/.env.example

# ${adminKey}
openssl rand -hex 32

# ${start}
docker compose pull
docker compose up -d --wait

# ${lookup}
curl -X POST http://localhost:8080/v1/keys \\
  -H "Authorization: Bearer $API_ADMIN_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"billing","scope":"read"}'
curl -H "Authorization: Bearer $API_KEY" \\
  http://localhost:8080/v1/ruc/20131312955`;
}

export const content: Localized<DockerContent> = {
  es: {
    title: "Descarga, inicia, consulta",
    requirements:
      "Funciona en amd64 y arm64. Reserva 1\u00a0GB de memoria y 10\u00a0GB de disco libre. La primera sincronización empieza sola y tarda unos minutos.",
    copy: {
      idle: "Copiar los comandos",
      copied: "Copiado",
      failed: "No se pudo copiar",
    },
    commandsLabel: "Comandos para desplegar y hacer la primera consulta",
    commands: commands([
      "Descarga el archivo de Compose y la configuración",
      "Guarda el resultado en .env como API_ADMIN_KEY",
      "Descarga las imágenes e inicia",
      "Crea una clave y consulta un RUC con ella",
    ]),
  },
  en: {
    title: "Pull, start, ask",
    requirements:
      "Works on amd64 and arm64. Plan for 1\u00a0GB of memory and 10\u00a0GB of free disk. The first sync runs on its own and takes a few minutes.",
    copy: { idle: "Copy the commands", copied: "Copied", failed: "Could not copy" },
    commandsLabel: "Commands to deploy and make the first lookup",
    commands: commands([
      "Get the Compose file and the configuration",
      "Put the result in .env as API_ADMIN_KEY",
      "Pull the images and start",
      "Create a key, then look up a RUC with its secret",
    ]),
  },
};
