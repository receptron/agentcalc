// A cell written as a bare value calculates as the same value written as { v }.
// Rerun with BARE_CELLS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ToolContext } from "gui-chat-protocol";
import { bareCellAsObject } from "../../src/engine/bareCells.ts";
import { calculateWorkbook } from "../../src/engine/calculator.ts";
import { normalizeData } from "../../src/engine/normalizeData.ts";
import type { SheetData } from "../../src/engine/types.ts";
import { executeSpreadsheet } from "../../src/core/plugin.ts";
import type { StorableCell } from "../../src/core/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("bareCellAsObject", () => {
  it("writes each bare value as { v }", () => {
    const row = normalizeData([[1, "=A1+1", "", true, false, 0]])[0] ?? [];
    assert.deepEqual(row.map(bareCellAsObject), [{ v: 1 }, { v: "=A1+1" }, { v: "" }, { v: true }, { v: false }, { v: 0 }]);
  });

  it("keeps cell objects and null gaps as they are", () => {
    const cell = { v: 2, f: "0.0" };
    const row = normalizeData([[cell, null, {}, { v: null }]])[0] ?? [];
    const result = row.map(bareCellAsObject);
    assert.deepEqual(result, [cell, null, {}, { v: null }]);
    assert.equal(result[0], cell, "the same cell object");
  });
});

const calculatedData = (sheets: { name: string; data: unknown[][] }[]): unknown[][][] =>
  calculateWorkbook(sheets.map((sheet): SheetData => ({ name: sheet.name, data: normalizeData(sheet.data) }))).map((sheet) => sheet.data);

const wrapped = (rows: unknown[][]): unknown[][] =>
  rows.map((row) => row.map((cell) => (typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean" ? { v: cell } : cell)));

describe("a bare cell calculates as the { v } cell", () => {
  const cases: [string, unknown[][]][] = [
    ["a formula", [[1, "=A1+1"]]],
    ["an error formula", [[1, "=1/0", "=ISERROR(B1)"]]],
    ["date text", [["2025-01-03", "=A1+1"]]],
    ["percent text", [["5%", "=A1*2"]]],
    ["a table formula", [["=SEQUENCE(2)", 5]]],
    ["text read by a formula", [["x", '=A1&"!"', "=LEN(A1)"]]],
  ];
  cases.forEach(([label, rows]) =>
    it(label, () => assert.deepEqual(calculatedData([{ name: "S", data: rows }]), calculatedData([{ name: "S", data: wrapped(rows) }]))),
  );

  it("across sheets", () => {
    const bare = [
      { name: "A", data: [[2, "=B!A1*3"]] },
      { name: "B", data: [["=A!A1+1"]] },
    ];
    const asObjects = bare.map((sheet) => ({ ...sheet, data: wrapped(sheet.data) }));
    const values = calculatedData(bare);
    assert.deepEqual(values, calculatedData(asObjects));
    assert.deepEqual(values[0]?.[0], [2, 9]);
  });
});

const baseSeed = Number(process.env["BARE_CELLS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_WORKBOOKS = 300;
const ROWS = 3;
const COLUMNS = 3;
const BARE_SHARE = 0.5;

const STORED = [
  null,
  0,
  1,
  -2.5,
  "",
  "x",
  "5%",
  "2025-01-03",
  "03/04/2025",
  true,
  false,
  "=A1+1",
  "=B2*2",
  "=SUM(A1:C3)",
  "=1/0",
  '=A1&"!"',
  "=S2!A1+1",
  "=SEQUENCE(2)",
  "=C3",
  "=COUNTA(A1:C3)",
];

const generatedRows = (random: Random): unknown[][] =>
  Array.from({ length: ROWS }, () =>
    Array.from({ length: COLUMNS }, () => {
      const value = pick(random, STORED);
      return value === null || random() < BARE_SHARE ? value : { v: value };
    }),
  );

describe(`generated workbooks calculate alike with bare cells or { v } cells (seed ${baseSeed})`, () => {
  it("for every cell", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_WORKBOOKS }, () => [
      { name: "S", data: generatedRows(random) },
      { name: "S2", data: generatedRows(random) },
    ]).forEach((bare) => {
      const asObjects = bare.map((sheet) => ({ ...sheet, data: wrapped(sheet.data) }));
      assert.deepEqual(calculatedData(bare), calculatedData(asObjects), `seed ${baseSeed}: ${JSON.stringify(bare)}`);
    });
  });
});

describe("the reply reads a bare cell as the { v } cell", () => {
  const context: ToolContext = {};
  const reply = async (data: StorableCell[][]): Promise<string> =>
    (await executeSpreadsheet(context, { title: "t", sheets: [{ name: "S", data }], explain: ["C1", "D1"] })).message ?? "";

  it("names the error and explains the formula and the date", async () => {
    const bare = await reply([[1, "=1/0", "=A1+1", "2025-01-03"]]);
    assert.equal(bare, await reply([[{ v: 1 }, { v: "=1/0" }, { v: "=A1+1" }, { v: "2025-01-03" }]]));
    assert.match(bare, /S!B1 = #DIV\/0! \(=1\/0\)/);
    assert.match(bare, /S!C1 = 2, from =A1\+1/);
    assert.match(bare, /S!D1 = 45660, a value, not a formula/);
  });
});
