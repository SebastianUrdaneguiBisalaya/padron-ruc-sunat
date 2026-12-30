export type Outcome = "found" | "not_found" | "invalid";

interface Row {
  ruc: string;
  result: Outcome;
  name?: string;
  status?: string;
  condition?: string;
}

const found = (ruc: string, name: string, status = "ACTIVO", condition = "HABIDO"): Row => ({
  ruc,
  result: "found",
  name,
  status,
  condition,
});

/** The last page of a long list. The taxpayers are invented and the values are those of SUNAT. */
export const rows: readonly Row[] = [
  found("20987654008", "TALLERES NIEBLA SUR S.A.C."),
  found("20987654016", "PAPELERA LOMA AZUL E.I.R.L.", "ACTIVO", "NO HABIDO"),
  { ruc: "20987654024", result: "not_found" },
  found("20987654032", "CAFÉ LOMA AZUL S.A.C."),
  found("20987654041", "CARGA GARÚA LENTA S.R.L.", "SUSPENSION TEMPORAL"),
  { ruc: "20987654", result: "invalid" },
  found("20987654059", "TEXTILES BRUMA NORTE S.A.", "BAJA DEFINITIVA"),
  found("20987654067", "BAZAR TRES FAROLES S.A.C."),
  found("20987654075", "AGRÍCOLA VALLE DE PAPEL S.A.", "ACTIVO", "NO HALLADO"),
  found("20987654083", "IMPRENTA LUNA DE COBRE E.I.R.L."),
  found("20987654091", "PESQUERA MAR DE TIZA S.A.C.", "BAJA DE OFICIO", "NO HABIDO"),
  found("20987654105", "LIBRERÍA PUERTO NUBE S.R.L."),
  found("20987654113", "OBRAS CERRO DE VIDRIO S.A.C.", "ACTIVO", "PENDIENTE"),
  found("20987654121", "PANADERÍA TRIGO LEJANO E.I.R.L."),
];

/** RUCs in the list, in pages of 20 like those of the platform. */
export const total = 1254;
export const page = Math.ceil(total / 20);
