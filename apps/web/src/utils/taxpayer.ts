import { z } from "zod";

const RUC = /^\d{11}$/;

export const isRuc = (text: string) => RUC.test(text);

const value = z.string().nullable();

export const taxpayerSchema = z.object({
  ruc: z.string(),
  name: z.string(),
  status: z.string(),
  condition: value,
  ubigeo: value,
  streetType: value,
  streetName: value,
  zoneCode: value,
  zoneType: value,
  number: value,
  interior: value,
  lot: value,
  apartment: value,
  block: value,
  kilometer: value,
});
export type Taxpayer = z.infer<typeof taxpayerSchema>;
