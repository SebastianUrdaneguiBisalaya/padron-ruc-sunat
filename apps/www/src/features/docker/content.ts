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
curl -fsSLO https://raw.githubusercontent.com/$repo/.env.example

# ${adminKey}
export API_ADMIN_KEY=$(openssl rand -hex 32)
(
  umask 077
  grep -v '^API_ADMIN_KEY=' .env.example > .env
  printf 'API_ADMIN_KEY=%s\\n' "$API_ADMIN_KEY" >> .env
)

# ${start}
docker compose pull
docker compose up -d --wait

# ${lookup}
curl -X POST http://localhost:8080/v1/keys \\
  -H "Authorization: Bearer $API_ADMIN_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"billing","scope":"read"}'
read -rs API_KEY < /dev/tty
curl -H "Authorization: Bearer $API_KEY" \\
  http://localhost:8080/v1/ruc/20131312955`;
}

export const content: Localized<DockerContent> = {
  es: {
    title: "Descarga, inicia, consulta",
    requirements:
      "La API funciona en amd64 y arm64. Reserva 1\u00a0GB de memoria y 10\u00a0GB de disco libre. La primera sincronización empieza sola y tarda unos minutos. Para añadir el servidor MCP y la plataforma web, configura COMPOSE_PROFILES=mcp,web en .env. La plataforma también necesita Resend o Google para iniciar sesión.",
    copy: {
      idle: "Copiar los comandos",
      copied: "Copiado",
      failed: "No se pudo copiar",
    },
    commandsLabel: "Comandos para desplegar y hacer la primera consulta",
    commands: commands([
      "En una carpeta nueva, descarga Compose y la configuración",
      "Genera y guarda la clave del propietario",
      "Descarga las imágenes e inicia",
      "Tras la primera sincronización, crea una clave y pega su secreto",
    ]),
  },
  en: {
    title: "Pull, start, ask",
    requirements:
      "The API runs on amd64 and arm64. Plan for 1\u00a0GB of memory and 10\u00a0GB of free disk. The first sync runs on its own and takes a few minutes. Set COMPOSE_PROFILES=mcp,web in .env to include the MCP server and the web platform, which also needs Resend or Google to sign in.",
    copy: { idle: "Copy the commands", copied: "Copied", failed: "Could not copy" },
    commandsLabel: "Commands to deploy and make the first lookup",
    commands: commands([
      "In a new directory, get the Compose file and configuration",
      "Generate and save the owner key",
      "Pull the images and start",
      "After the first sync, create a key and paste its secret",
    ]),
  },
};
