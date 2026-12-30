import { defineTexts } from "../texts.ts";

export const roleTexts = defineTexts({
  en: {
    names: { read: "Read", write: "Write", admin: "Administration" },
    descriptions: {
      read: "Looks up taxpayers and creates their own read keys",
      write: "Also syncs the registry and creates write keys",
      admin: "Also manages the team and sees every key",
    },
  },
  es: {
    names: { read: "Lectura", write: "Escritura", admin: "Administración" },
    descriptions: {
      read: "Consulta contribuyentes y crea sus claves de lectura",
      write: "Además, sincroniza el padrón y crea claves de escritura",
      admin: "Además, gestiona el equipo y ve todas las claves",
    },
  },
});
