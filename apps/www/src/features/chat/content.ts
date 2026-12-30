import type { Localized } from "@/shared/i18n";

const calls = [
  'lookup_ruc({"ruc":"20987654008"})',
  'lookup_rucs({"rucs":["20987654016","20987654024"]})',
  'search_taxpayers({"name":"Loma Azul"})',
] as const;
interface ChatContent {
  title: string;
  note: string;
  turns: readonly [string, (typeof calls)[number], string][];
}
export const content: Localized<ChatContent> = {
  es: {
    title: "Pregúntale a tu asistente por un proveedor",
    note: "Ejemplo de conversación con el servidor MCP y datos ficticios. Es una demostración independiente, sin conexión a un chat real ni afiliación con Anthropic.",
    turns: [
      [
        "¿A quién pertenece el RUC 20987654008?",
        calls[0],
        "A Talleres Niebla Sur S.A.C. Figura como activo y su domicilio está habido.",
      ],
      [
        "Revisa también el 20987654016 y el 20987654024.",
        calls[1],
        "El 20987654016 corresponde a Papelera Loma Azul E.I.R.L. Está activo, pero su domicilio figura como no habido. El 20987654024 no aparece en el padrón.",
      ],
      [
        "¿Qué otras empresas llevan Loma Azul en el nombre?",
        calls[2],
        "Encontré dos coincidencias. Además de la papelera, está Café Loma Azul S.A.C., con RUC 20987654032.",
      ],
    ],
  },
  en: {
    title: "Ask your assistant about a supplier",
    note: "Example conversation with the MCP server using fictional data. This independent demo has no live chat or affiliation with Anthropic.",
    turns: [
      [
        "Who holds RUC 20987654008?",
        calls[0],
        "Talleres Niebla Sur S.A.C. The registry lists it as active with a confirmed address (HABIDO).",
      ],
      [
        "Check 20987654016 and 20987654024 too.",
        calls[1],
        "20987654016 belongs to Papelera Loma Azul E.I.R.L. It’s active, but its address is listed as NO HABIDO. I couldn’t find 20987654024 in the registry.",
      ],
      [
        "Which other companies have Loma Azul in their name?",
        calls[2],
        "I found two matches. Besides the paper company, there’s Café Loma Azul S.A.C., RUC 20987654032.",
      ],
    ],
  },
};
