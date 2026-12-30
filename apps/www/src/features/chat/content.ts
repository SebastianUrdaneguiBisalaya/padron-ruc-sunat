import type { Localized } from "@/shared/i18n";

interface Call {
  tool: "lookup_ruc" | "lookup_rucs" | "search_taxpayers";
  request: string;
  /** Some fields of the answer, with their real names. */
  response: string;
}

interface Turn {
  question: string;
  call: Call;
  answer: string;
}

interface ChatContent {
  title: string;
  summary: string;
  example: string;
  note: string;
  person: string;
  request: string;
  response: string;
  turns: readonly Turn[];
}

const calls = {
  one: {
    tool: "lookup_ruc",
    request: '{"ruc": "20987654008"}',
    response: '"status": "ACTIVO", "condition": "HABIDO"',
  },
  several: {
    tool: "lookup_rucs",
    request: '{"rucs": ["20987654016", "20987654024"]}',
    response: '"status": "found", "status": "not_found"',
  },
  search: {
    tool: "search_taxpayers",
    request: '{"name": "loma azul"}',
    response: '"count": 2, "total": 2',
  },
} as const satisfies Record<string, Call>;

export const content: Localized<ChatContent> = {
  es: {
    title: "Pregúntale a tu asistente por un proveedor",
    summary:
      "Conecta tu asistente al servidor MCP con una clave de lectura. Puede consultar un RUC, revisar hasta 100 a la vez o buscar por nombre, y responde con los datos de tu propio padrón.",
    example: "Ejemplo de conversación",
    note: "Conversación de ejemplo con contribuyentes ficticios. Proyecto independiente, sin afiliación con Anthropic.",
    person: "Pregunta:",
    request: "Consulta",
    response: "Resultado",
    turns: [
      {
        question: "¿A quién pertenece el RUC 20987654008?",
        call: calls.one,
        answer: "A Talleres Niebla Sur S.A.C. Está activo y su domicilio figura como habido.",
      },
      {
        question: "Revisa también el 20987654016 y el 20987654024.",
        call: calls.several,
        answer:
          "El 20987654016 es de Papelera Loma Azul E.I.R.L. Está activo, pero su domicilio figura como no habido. El 20987654024 no aparece en el padrón.",
      },
      {
        question: "¿Qué otras empresas llevan Loma Azul en el nombre?",
        call: calls.search,
        answer:
          "Hay dos coincidencias. Además de la papelera, está Café Loma Azul S.A.C., con RUC 20987654032.",
      },
    ],
  },
  en: {
    title: "Ask your assistant about a supplier",
    summary:
      "Connect your assistant to the MCP server with a read key. It can look up one RUC, check up to 100 at once or search by name, and it answers from your own copy of the registry.",
    example: "Example conversation",
    note: "Example conversation with fictional taxpayers. An independent project, not affiliated with Anthropic.",
    person: "Question:",
    request: "Request",
    response: "Result",
    turns: [
      {
        question: "Who does RUC 20987654008 belong to?",
        call: calls.one,
        answer:
          "Talleres Niebla Sur S.A.C. It’s active, and SUNAT lists its address as HABIDO, which means confirmed.",
      },
      {
        question: "Check 20987654016 and 20987654024 too.",
        call: calls.several,
        answer:
          "20987654016 is Papelera Loma Azul E.I.R.L. It’s active, but its address is NO HABIDO: SUNAT could not confirm it. 20987654024 is not in the registry.",
      },
      {
        question: "Which other companies have Loma Azul in their name?",
        call: calls.search,
        answer:
          "There are two matches. Besides the paper company, there’s Café Loma Azul S.A.C., with RUC 20987654032.",
      },
    ],
  },
};
