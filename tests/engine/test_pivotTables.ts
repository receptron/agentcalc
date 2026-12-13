import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import { PIVOT_FUNCTIONS } from "../../src/engine/pivotSpec.ts";

const VALID = { source: "Data!A1:E50", at: "h2", rows: ["Region"], columns: ["Quarter"], values: [{ field: "Sales", function: "sum" }] };

describe("readPivotTables", () => {
  it("reads a pivot: its source, anchor, fields and its value field's function", () => {
    const { pivots, problems } = readPivotTables([VALID]);
    assert.deepEqual(problems, []);
    assert.deepEqual(pivots, [
      {
        source: "Data!A1:E50",
        at: "H2",
        anchor: { row: 1, col: 7 },
        rows: ["Region"],
        columns: ["Quarter"],
        values: ["Sales"],
        functions: ["SUM"],
        filters: [],
      },
    ]);
  });

  it("takes SUM for a value field without a function, or given as a bare name, and no column fields when left out", () => {
    const { pivots } = readPivotTables([{ source: " A1:C9 ", at: "$E$1", rows: [" Region "], values: ["Sales", { field: "Qty" }] }]);
    assert.deepEqual(pivots[0], {
      source: "A1:C9",
      at: "E1",
      anchor: { row: 0, col: 4 },
      rows: ["Region"],
      columns: [],
      values: ["Sales", "Qty"],
      functions: ["SUM", "SUM"],
      filters: [],
    });
  });

  it("reads every function Excel's value field settings offer, for several value fields alike or each its own", () => {
    PIVOT_FUNCTIONS.forEach((name) => {
      const { pivots } = readPivotTables([
        {
          ...VALID,
          values: [
            { field: "Sales", function: name.toLowerCase() },
            { field: "Qty", function: name },
          ],
        },
      ]);
      assert.deepEqual(pivots[0]?.functions, [name, name], name);
    });
    const mixed = PIVOT_FUNCTIONS.map((name, index) => ({ field: `F${index}`, function: name }));
    assert.deepEqual(readPivotTables([{ ...VALID, values: mixed }]).pivots[0]?.functions, [...PIVOT_FUNCTIONS]);
  });
});

describe("readPivotTables", () => {
  it("leaves out an entry it cannot read and says why, keeping the others", () => {
    const cases: [unknown, string][] = [
      [null, "it is not an object"],
      ["pivot", "it is not an object"],
      [{ ...VALID, source: "A1" }, '"source"'],
      [{ ...VALID, source: 12 }, '"source"'],
      [{ ...VALID, source: "nonsense" }, '"source"'],
      [{ ...VALID, at: "H2:H3" }, '"at"'],
      [{ ...VALID, at: "A0" }, '"at"'],
      [{ ...VALID, at: "A2147483648" }, '"at"'],
      [{ ...VALID, at: "A1048577" }, '"at"'],
      [{ ...VALID, at: "XFE1" }, '"at"'],
      [{ ...VALID, source: "Data!A1:C1048577" }, '"source"'],
      [{ ...VALID, source: "A1:XFE9" }, '"source"'],
      [{ ...VALID, at: undefined }, '"at"'],
      [{ ...VALID, rows: [] }, '"rows"'],
      [{ ...VALID, rows: "Region" }, '"rows"'],
      [{ ...VALID, rows: ["Region", ""] }, '"rows"'],
      [{ ...VALID, rows: ["Region", 3] }, '"rows"'],
      [{ ...VALID, columns: "Quarter" }, '"columns"'],
      [{ ...VALID, values: [] }, '"values"'],
      [{ ...VALID, values: undefined }, '"values"'],
      [{ ...VALID, values: [{ fn: "SUM" }] }, '"values"'],
      [{ ...VALID, values: [""] }, '"values"'],
      [{ ...VALID, values: [{ field: "Sales", function: "TOTAL" }] }, "must be one of"],
      [{ ...VALID, values: [{ field: "Sales", function: 3 }] }, "must be one of"],
    ];
    cases.forEach(([entry, reason]) => {
      const { pivots, problems } = readPivotTables([VALID, entry]);
      assert.equal(pivots.length, 1, JSON.stringify(entry));
      assert.equal(problems.length, 1, JSON.stringify(entry));
      assert.ok(problems[0]?.startsWith("pivot 2: ") && problems[0].includes(reason), `${JSON.stringify(entry)}: ${problems[0]}`);
    });
  });

  it("reads an anchor and a source up to Excel's last row and column", () => {
    const { pivots, problems } = readPivotTables([
      { ...VALID, at: "$XFD$1048576", source: "Data!A1:XFD1048576" },
      { ...VALID, source: "A1:C1048576" },
    ]);
    assert.deepEqual(problems, []);
    assert.deepEqual(
      pivots.map(({ at, anchor, source }) => ({ at, anchor, source })),
      [
        { at: "XFD1048576", anchor: { row: 1048575, col: 16383 }, source: "Data!A1:XFD1048576" },
        { at: "H2", anchor: { row: 1, col: 7 }, source: "A1:C1048576" },
      ],
    );
  });
});

describe("readPivotTables", () => {
  it("reads nothing, without a problem, when there are no pivots; a non-list is one problem", () => {
    assert.deepEqual(readPivotTables(undefined), { pivots: [], problems: [] });
    assert.deepEqual(readPivotTables(null), { pivots: [], problems: [] });
    assert.deepEqual(readPivotTables([]), { pivots: [], problems: [] });
    assert.deepEqual(readPivotTables({ source: "A1:B2" }), { pivots: [], problems: ['"pivots" must be a list'] });
  });
});
