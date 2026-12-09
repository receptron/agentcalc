// OFFSET and INDIRECT (#320): each call is replaced by the reference it names before the formula is
// evaluated, so every function reads a real reference. Microsoft's examples, the reference
// arithmetic, and a generated check: SUM(OFFSET(A1,r,c,h,w)) is the SUM of the range it names.
// Rerun with OFFSET_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { indirectBounds, offsetBounds, offsetSize, referenceBounds, referenceText } from "../../src/engine/referenceArithmetic.ts";
import { resolveReferenceCalls } from "../../src/engine/referenceCalls.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const ROWS = [
  [1, 10, "a"],
  [2, 20, "b"],
  [3, 30, "c"],
  [4, 40, "d"],
];

describe("reference arithmetic", () => {
  it("moves and sizes a reference, a negative size reaching back", () => {
    const base = referenceBounds("B2");
    assert.ok(base);
    assert.equal(referenceText(offsetBounds(base, { rows: 1, cols: 1 }) ?? base), "C3");
    assert.equal(referenceText(offsetBounds(base, { rows: 0, cols: 0, height: 2, width: 3 }) ?? base), "B2:D3");
    assert.equal(referenceText(offsetBounds(base, { rows: 0, cols: 0, height: -2, width: 1 }) ?? base), "B1:B2");
  });

  it("is null for a size of 0 or a reference leaving the sheet", () => {
    const base = referenceBounds("A1");
    assert.ok(base);
    assert.equal(offsetBounds(base, { rows: -1, cols: 0 }), null);
    assert.equal(offsetBounds(base, { rows: 0, cols: 0, height: 0 }), null);
    assert.equal(offsetBounds(base, { rows: 0, cols: 16384 }), null);
  });

  it("truncates a size toward zero, a nonzero size below one counting as one cell", () => {
    const sizes: [number, number][] = [
      [1.7, 1],
      [2.99, 2],
      [-2.5, -2],
      [0.9, 1],
      [1e-9, 1],
      [-0.5, -1],
      [-1e-9, -1],
      [3, 3],
      [-3, -3],
    ];
    sizes.forEach(([size, cells]) => assert.equal(offsetSize(size), cells, String(size)));
    [0, -0].forEach((size) => assert.equal(offsetSize(size), 0, String(size)));
  });

  it("names one column for a width of 0.9 (#1016)", () => {
    const base = referenceBounds("C3");
    assert.ok(base);
    assert.equal(referenceText(offsetBounds(base, { rows: 2, cols: 2, height: 3, width: 0.9 }) ?? base), "E5:E7");
    assert.equal(referenceText(offsetBounds(base, { rows: 2, cols: 2, height: -0.5, width: 1 }) ?? base), "E5");
  });

  it("reads A1 and R1C1 text, relative parts from the current cell", () => {
    assert.equal(
      referenceText(indirectBounds("'My Sheet'!$B$2", true) ?? { sheetPrefix: "", startCol: 0, startRow: 1, endCol: 0, endRow: 1 }),
      "'My Sheet'!B2",
    );
    assert.deepEqual(indirectBounds("R2C3", false), { sheetPrefix: "", startRow: 2, endRow: 2, startCol: 2, endCol: 2 });
    assert.deepEqual(indirectBounds("R[1]C[-1]", false, { row: 4, col: 2 }), { sheetPrefix: "", startRow: 6, endRow: 6, startCol: 1, endCol: 1 });
    assert.equal(indirectBounds("R[1]C1", false), null);
    ["zzz", "A0", "R0C1", "", "A1:B2:C3", " B2", "B2 "].forEach((text) => assert.equal(indirectBounds(text, text !== "R0C1"), null, text));
    assert.ok(indirectBounds("$b$2", true));
  });
});

describe("OFFSET", () => {
  const MICROSOFT = [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 4, 5, 6],
    [0, 0, 0, 7, 8, 9],
    [0, 0, 0, 1, 1, 1],
    [0, 7, 0, 0, 0, 0],
    [0, 1, 2, 0, 0, 0],
    [0, 3, 4, 5, 0, 0],
  ];

  it("answers Microsoft's examples", () => {
    assert.equal(valueBelow(MICROSOFT, "=OFFSET(D3,3,-2,1,1)"), 7);
    assert.equal(valueBelow(MICROSOFT, "=SUM(OFFSET(D3:F5,3,-2,3,3))"), 22);
    assert.equal(valueBelow(MICROSOFT, "=OFFSET(D3,-3,-3)"), "#REF!");
  });

  it("is a reference every function reads", () => {
    assert.equal(valueBelow(ROWS, "=SUM(OFFSET(A1,0,0,3,1))"), 6);
    assert.equal(valueBelow(ROWS, "=AVERAGE(OFFSET(A1,0,1,4))"), 25);
    assert.equal(valueBelow(ROWS, "=INDEX(OFFSET(A1,0,0,4,3),2,3)"), "b");
    assert.equal(valueBelow(ROWS, "=MATCH(3,OFFSET(A1,0,0,4,1),0)"), 3);
    assert.equal(valueBelow(ROWS, "=ROW(OFFSET(A1,2,0))"), 3);
    assert.equal(valueBelow(ROWS, "=OFFSET(A1,1,0)+1"), 3);
    assert.equal(valueBelow(ROWS, "=SUM(OFFSET(OFFSET(A1,1,0),0,0,2,1))"), 5);
    assert.deepEqual(spilledBeside("=OFFSET(A1,0,0,2,2)", ROWS), [
      [1, 10],
      [2, 20],
    ]);
  });

  it("reads a reference a LET name holds, and leaves an IF branch not taken alone", () => {
    assert.equal(valueBelow(ROWS, "=LET(x,A1:A3,SUM(OFFSET(x,1,0,2,1)))"), 5);
    assert.equal(valueBelow(ROWS, '=LET(t,"B2",INDIRECT(t))'), 20);
    assert.equal(valueBelow(ROWS, "=IF(FALSE,OFFSET(A1,1/0,0),1)"), 1);
    assert.equal(valueBelow(ROWS, "=OFFSET(A1,1,0)+LET(x,1,x)"), 3);
    assert.equal(valueBelow(ROWS, "=IF(TRUE,ROW(OFFSET(A1,2,0)),0)"), 3);
    assert.equal(valueBelow(ROWS, "=IF(A1>0,SUM(OFFSET(A1,0,0,3,1)),0)"), 6);
    assert.equal(valueBelow(ROWS, '=SUMIF(OFFSET(A1,0,0,4,1),">2")'), 7);
  });

  it("is left for a function that evaluates only some arguments, or binds names, to resolve piece by piece", () => {
    const readsNothing = {
      getCellValue: () => assert.fail("read"),
      getRangeValues: () => assert.fail("read"),
      evaluateFormula: () => assert.fail("evaluated"),
    };
    ["IF(FALSE,INDIRECT(A1),1)", "IFERROR(1,OFFSET(A1,0,0))", "CHOOSE(1,1,INDIRECT(A1))", "LET(x,A1,OFFSET(x,1,0))"].forEach((formula) => {
      assert.equal(resolveReferenceCalls(formula, readsNothing), formula, formula);
    });
  });

  it("is resolved when such a name stands only inside a string literal", () => {
    const numbers = { getCellValue: () => 0, getRangeValues: () => [], evaluateFormula: (text: string) => Number(text) };
    assert.equal(resolveReferenceCalls('LEN("IF(")+OFFSET(A1,1,0)', numbers), 'LEN("IF(")+A2');
  });

  it("answers an argument's error, catchable by IFERROR", () => {
    assert.equal(valueBelow(ROWS, "=OFFSET(A1,1/0,0)"), "#DIV/0!");
    assert.equal(valueBelow(ROWS, '=IFERROR(OFFSET(A1,-5,0),"off")'), "off");
    assert.equal(formulaValue("=OFFSET(5,1,1)"), "#VALUE!");
  });
});

describe("INDIRECT", () => {
  it("answers Microsoft's examples", () => {
    const rows = [
      ["Data", "Data"],
      ["B2", 1.333],
      ["B3", 45],
      ["George", 10],
      [5, 62],
    ];
    assert.equal(valueBelow(rows, "=INDIRECT(A2)"), 1.333);
    assert.equal(valueBelow(rows, "=INDIRECT(A3)"), 45);
    assert.equal(valueBelow(rows, '=INDIRECT("B"&A5)'), 62);
  });

  it("reads R1C1, another sheet, and text built by ADDRESS", () => {
    assert.equal(valueBelow(ROWS, '=INDIRECT("R2C2",FALSE)'), 20);
    assert.equal(valueBelow(ROWS, '=SUM(INDIRECT("R1C1:R4C1",FALSE))'), 10);
    assert.equal(valueBelow(ROWS, "=INDIRECT(ADDRESS(3,2))"), 30);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "S", data: [[{ v: '=INDIRECT("Other!A1")+INDIRECT("\'My Sheet\'!A1")' }]] },
      { name: "Other", data: [[{ v: 7 }]] },
      { name: "My Sheet", data: [[{ v: 100 }]] },
    ]);
    assert.equal(sheet?.data[0]?.[0], 107);
  });

  it("is #REF! for text that is no reference, and leaves text in a literal alone", () => {
    assert.equal(formulaValue('=INDIRECT("zzz")'), "#REF!");
    assert.equal(formulaValue("=INDIRECT(1)"), "#REF!");
    assert.equal(formulaValue('=IFERROR(INDIRECT("bad"),"x")'), "x");
    assert.equal(formulaValue('=LEN("OFFSET(A1,1,1)")'), 14);
  });

  it("is a circular reference when it reads its own cell, as a range would be", () => {
    const result = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: '=SUM(INDIRECT("A1:A2"))' }], [{ v: 3 }]] });
    assert.deepEqual(
      (result.errors ?? []).map((error) => error.type),
      ["circular"],
    );
  });
});

const baseSeed = Number(process.env["OFFSET_SEED"] ?? Date.now() % 1_000_000);

describe("OFFSET with a fractional size, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  const COLUMN_E = [[1], [""], [""], [""], ["", "", "", "", 10], ["", "", "", "", 20], ["", "", "", "", 30]];
  it("reads a width of 0.9 as one column and truncates a height of 1.7", () => {
    assert.equal(valueBelow(COLUMN_E, "=SUM(OFFSET(C3,2,2,3,0.9))"), 60);
    assert.equal(valueBelow([[1], [2]], "=OFFSET(A1,0,0,1.7,1)"), 1);
    assert.equal(valueBelow([[1]], "=OFFSET(A1,2,2,1,0)"), "#REF!");
  });
});

const FRACTIONAL_SIZES = [0.9, 0.2, -0.5, -0.99, 1.7, 2.3, -2.5, 1, 2, -2, 0];

/** The cells a size spans from a start, written out independently: truncated toward zero, a nonzero
 *  size below one counting as one cell, a negative size reaching back. */
function expectedSpan(start: number, size: number): [number, number] | null {
  const whole = Math.trunc(size);
  if (size === 0) return null;
  const cells = whole === 0 ? 1 : Math.abs(whole);
  return size < 0 ? [start - cells + 1, start] : [start, start + cells - 1];
}

describe(`generated offsets with fractional sizes (seed ${baseSeed})`, () => {
  it("sum the cells of the range the truncated size names", () => {
    const random = seededRandom(baseSeed);
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 6 }, () => Math.floor(random() * 100)));
    Array.from({ length: 150 }).forEach(() => {
      const [rows, cols, height, width] = [
        2 + Math.floor(random() * 3),
        2 + Math.floor(random() * 2),
        pick(random, FRACTIONAL_SIZES),
        pick(random, FRACTIONAL_SIZES),
      ];
      const [rowSpan, colSpan] = [expectedSpan(1 + rows, height), expectedSpan(cols, width)];
      const formula = `=SUM(OFFSET(A1,${rows},${cols},${height},${width}))`;
      const named =
        rowSpan && colSpan && referenceText({ sheetPrefix: "", startRow: rowSpan[0], endRow: rowSpan[1], startCol: colSpan[0], endCol: colSpan[1] });
      const expected = named ? valueBelow(grid, `=SUM(${named})`) : "#REF!";
      assert.equal(valueBelow(grid, formula), expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});

describe(`generated offsets (seed ${baseSeed})`, () => {
  it("sum the cells of the range they name", () => {
    const random = seededRandom(baseSeed);
    const grid = Array.from({ length: 8 }, () => Array.from({ length: 5 }, () => Math.floor(random() * 100)));
    Array.from({ length: 150 }).forEach(() => {
      const [rows, cols] = [Math.floor(random() * 5), Math.floor(random() * 3)];
      const [height, width] = [1 + Math.floor(random() * 3), 1 + Math.floor(random() * 2)];
      const named = referenceText({ sheetPrefix: "", startRow: 1 + rows, endRow: rows + height, startCol: cols, endCol: cols + width - 1 });
      const viaOffset = valueBelow(grid, `=SUM(OFFSET(A1,${rows},${cols},${height},${width}))`);
      assert.equal(viaOffset, valueBelow(grid, `=SUM(${named})`), `seed ${baseSeed}: ${rows},${cols},${height},${width}`);
    });
  });
});
