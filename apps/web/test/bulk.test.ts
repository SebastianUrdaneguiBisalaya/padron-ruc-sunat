import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { afterAll, beforeEach, expect, test } from "bun:test";

import { decode, guessColumn, parseCsv, readFile } from "../src/features/bulk/csv.ts";
import { toCsv } from "../src/features/bulk/export.ts";
import { lookUp } from "../src/features/bulk/look-up.ts";
import { MAX_RUCS, entriesOf, formSchema } from "../src/features/bulk/schemas.ts";
import type { Result, Row } from "../src/features/bulk/schemas.ts";
import { RequestError } from "../src/lib/request.ts";
import { startPlatform } from "./platform.ts";

const RUC = "20999900011";
const list = (length: number) => Array.from({ length }, (_, i) => String(20_000_000_000 + i));
const missing = (ruc: string): Result => ({ ruc, status: "not_found", taxpayer: null });

let asked: string[] = [];
const { call, stop } = await startPlatform(async (request) => {
  asked.push(new URL(request.url).pathname);
  const { rucs } = (await request.json()) as { rucs: string[] };
  return Response.json({ results: rucs.map(missing) });
});

beforeEach(() => {
  asked = [];
});

afterAll(stop);

test("a part of the list reaches the API, only with a session", async () => {
  const body = { rucs: [RUC] };
  expect((await call("taxpayers/batch", "POST", { body })).status).toBe(401);
  expect(asked).toEqual([]);
  expect(await call("taxpayers/batch", "POST", { as: "read", body })).toEqual({
    status: 200,
    body: { results: [missing(RUC)] },
  });
  expect(asked).toEqual(["/v1/ruc/batch"]);
});

test.each([[[]], [list(101)], [["123"]], [[`${RUC}\n`]]])(
  "a wrong list never reaches the API: %#",
  async (rucs) => {
    const { status } = await call("taxpayers/batch", "POST", { as: "read", body: { rucs } });
    expect(status).toBe(400);
    expect(asked).toEqual([]);
  },
);

async function collect(rucs: string[], options: Parameters<typeof lookUp>[1]) {
  const received: string[] = [];
  let error: unknown;
  try {
    for await (const results of lookUp(rucs, options)) {
      received.push(...results.map(({ ruc }) => ruc));
    }
  } catch (failure) {
    error = failure;
  }
  return { received, error };
}

test("a long list is sent in parts, without losing or repeating any", async () => {
  const sizes: number[] = [];
  const rucs = list(250);
  const { received, error } = await collect(rucs, {
    signal: new AbortController().signal,
    send: async (part) => {
      sizes.push(part.length);
      return part.map(missing);
    },
  });
  expect(error).toBeUndefined();
  expect(sizes).toEqual([100, 100, 50]);
  expect(received).toEqual(rucs);
});

test("a failure keeps what arrived, and too many requests only make it wait", async () => {
  const problems = ["", "rate_limited", "rate_limited", "", "offline"];
  const { received, error } = await collect(list(300), {
    signal: new AbortController().signal,
    wait: 0,
    send: async (part) => {
      const code = problems.shift();
      if (code) throw new RequestError(code);
      return part.map(missing);
    },
  });
  expect(received).toEqual(list(200));
  expect(error).toEqual(new RequestError("offline"));
});

test("a limit that never ends is an error", async () => {
  const { error } = await collect(list(1), {
    signal: new AbortController().signal,
    wait: 0,
    send: () => Promise.reject(new RequestError("rate_limited")),
  });
  expect(error).toEqual(new RequestError("rate_limited"));
});

test("cancelling keeps what arrived and sends nothing else", async () => {
  const controller = new AbortController();
  let sent = 0;
  const { received, error } = await collect(list(300), {
    signal: controller.signal,
    send: async (part) => {
      sent++;
      controller.abort();
      return part.map(missing);
    },
  });
  expect([sent, received.length]).toEqual([1, 100]);
  expect(error).toHaveProperty("name", "AbortError");
});

test("a file is read with its progress, whatever its encoding", async () => {
  const steps: number[] = [];
  expect(await readFile(new Blob(["RUC\n", RUC]), (done) => steps.push(done))).toBe(`RUC\n${RUC}`);
  expect(steps.at(-1)).toBe(1);
  const latin = Uint8Array.from([0x41, 0xd1, 0x4f]);
  const utf16 = Uint8Array.from([0xff, 0xfe, 0x41, 0, 0xd1, 0, 0x4f, 0]);
  const utf8 = new TextEncoder().encode("\uFEFFAÑO");
  expect([latin, utf16, utf8].map(decode)).toEqual(["AÑO", "AÑO", "AÑO"]);
});

test("a CSV has quotes, blank lines and the separator of any country", () => {
  const text = `Nombre;"N° de ""RUC"""\r\n"EJEMPLO; S.A.C.\nLIMA";${RUC}\r\n;\r\nOTRO;123`;
  const table = parseCsv("a.csv", text);
  expect(table).toEqual({
    name: "a.csv",
    header: ["Nombre", 'N° de "RUC"'],
    rows: [
      ["EJEMPLO; S.A.C.\nLIMA", RUC],
      ["OTRO", "123"],
    ],
    columns: 2,
  });
  expect(guessColumn(table)).toBe(1);
  expect(entriesOf({ text: "", table, column: 1 })).toEqual([RUC, "123"]);
});

test("a file without names of columns loses no row", () => {
  expect(parseCsv("a.csv", `${RUC}\n123`)).toMatchObject({ header: null, rows: [[RUC], ["123"]] });
  expect(parseCsv("a.csv", "").rows).toEqual([]);
});

test("what was pasted and the file go together, up to the limit", () => {
  const table = parseCsv("a.csv", RUC);
  expect(entriesOf({ text: ' 1, 2;3\n\n"4"\t', table, column: 0 })).toEqual([
    "1",
    "2",
    "3",
    "4",
    RUC,
  ]);
  const text = list(MAX_RUCS).join("\n");
  expect(formSchema.safeParse({ text, table: null, column: 0 }).success).toBe(true);
  expect(formSchema.safeParse({ text, table, column: 0 }).success).toBe(false);
});

test("the export keeps zeros and accents, and runs no formula", async () => {
  const empty = Object.fromEntries(Object.keys(taxpayerTexts.es.fields).map((key) => [key, null]));
  const taxpayer = {
    ...empty,
    ruc: RUC,
    name: '=CMD("AÑO")',
    status: "ACTIVO",
    ubigeo: "010101",
    number: "-5",
  } as NonNullable<Row["taxpayer"]>;
  const rows: Row[] = [
    { ruc: RUC, status: "found", taxpayer },
    { ruc: "@SUM(A1)", status: "invalid", taxpayer: null },
  ];
  const csv = await toCsv(rows, taxpayerTexts.es.fields, bulkTexts.es, () => {});
  expect(csv.startsWith('\uFEFF"RUC","Resultado","Nombre","Estado"')).toBe(true);
  const [, found, invalid] = csv.split("\r\n");
  expect(found).toStartWith(`"${RUC}","Encontrado","'=CMD(""AÑO"")","ACTIVO","","010101"`);
  expect(found).toContain(`"'-5"`);
  expect(invalid).toStartWith(`"'@SUM(A1)","Inválido",""`);
});

test("a long export has every row once and tells its progress", async () => {
  const rows = list(1200).map((ruc): Row => ({ ruc, status: "not_found", taxpayer: null }));
  const steps: number[] = [];
  const csv = await toCsv(rows, taxpayerTexts.en.fields, bulkTexts.en, (done) => steps.push(done));
  const rucs = csv
    .trimEnd()
    .split("\r\n")
    .slice(1)
    .map((line) => line.slice(1, 12));
  expect(rucs).toEqual(list(1200));
  expect(steps).toEqual([500 / 1200, 1000 / 1200, 1]);
});
