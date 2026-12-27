// A catcher or choice whose answer is an empty cell written as a range over that one cell (`(A4:A4)`, `IF(TRUE,A4:A4)`)
// answers the empty cell, as the cell written `A4` does. A whole row or column the sheet bounds to one cell is read as
// that cell, as it already was unbracketed; a range on a sheet the workbook lacks is left to the call's own reading.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

// A1:A3 hold 1, 2, 3 and A4 is blank; B1:B4 hold 10, 20, 30, 40; T!A1 is blank.
const STORED_ROWS = [
  [{ v: 1 }, { v: 10 }],
  [{ v: 2 }, { v: 20 }],
  [{ v: 3 }, { v: 30 }],
  [{ v: null }, { v: 40 }],
];

/** What each formula answers, one per row below the stored rows of sheet S. */
function answersOnS(formulas: readonly string[]): CellValue[] {
  const data = [...STORED_ROWS, ...formulas.map((formula) => [{ v: formula }])];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([
    { name: "S", data },
    { name: "T", data: [[{ v: null }]] },
  ]);
  return formulas.map((_, row) => sheet?.data[STORED_ROWS.length + row]?.[0] ?? null);
}

const DRAW = 0.3;

/** `cell` written as the range from itself to itself, on its sheet. */
const asOneCellRange = (cell: string): string => `${cell}:${cell.slice(cell.lastIndexOf("!") + 1)}`;

describe("an empty cell written as a one-cell range in a catcher's first argument", () => {
  it("answers the empty cell, bracketed or chosen by a choice inside the catcher", () => {
    const formulas = ["=COUNTA(IFNA((A4:A4),0))", "=ISBLANK(IFNA((A4:A4),0))", "=COUNTA(IFERROR((A4:A4),0))", '=IFNA((A4:A4),0)&"!"'];
    const nested = ["=COUNTA(IFNA(IF(TRUE,A4:A4),0))", "=COUNTA(IFERROR(CHOOSE(1,A4:A4),B1))", "=COUNTA(IFNA(IF(A1=1,(A4:A4),0),1))"];
    assert.deepEqual(answersOnS([...formulas, ...nested]), [0, true, 0, "!", 0, 0, 0]);
  });

  it("answers as the cell written alone, whatever the catcher or choice and whatever reads it", () => {
    const shapes = [(range: string): string => `(${range})`, (range: string): string => `IF(TRUE,${range})`, (range: string): string => `CHOOSE(1,(${range}))`];
    const calls = [(arg: string): string => `IFNA(${arg},0)`, (arg: string): string => `IFERROR(${arg},B1)`, (arg: string): string => `IFNA(IFNA(${arg},0),1)`];
    const readers = (text: string): string[] => [
      `=COUNTA(${text})`,
      `=ISBLANK(${text})`,
      `=${text}&"!"`,
      `=ROWS(${text})`,
      `=COUNTBLANK(${text})`,
      `=TYPE(${text})`,
    ];
    ["A4", "$A$4", "S!A4", "T!A1", "A1"].forEach((cell) =>
      shapes.forEach((shape) =>
        calls.forEach((call) => {
          const written = (form: string): string[] => readers(call(shape(form)));
          assert.deepEqual(answersOnS(written(asOneCellRange(cell))), answersOnS(written(cell)), call(shape(asOneCellRange(cell))));
        }),
      ),
    );
  });

  it("reads a range over several cells as a range", () => {
    assert.deepEqual(answersOnS(["=COUNTA(IFNA((A3:A4),0))", "=ROWS(IFNA((A3:A4),0))"]), [2, 2]);
  });

  it("reads a whole row or column T bounds to one cell as that cell, bracketed or not", () => {
    [
      ["T!B:B", "T!B1"],
      ["T!2:2", "T!A2"],
      ["T!$B:$B", "T!B1"],
    ].forEach(([whole = "", cell = ""]) =>
      ["COUNTA(IFNA(({r}),0))", "COUNTA(IFNA({r},0))", "ISBLANK(IFNA(IF(TRUE,{r}),0))", 'IFNA(IF(TRUE,{r}),0)&"!"'].forEach((shape) => {
        const [wholeAnswer, cellAnswer] = answersOnS([`=${shape.replace("{r}", whole)}`, `=${shape.replace("{r}", cell)}`]);
        assert.deepEqual(wholeAnswer, cellAnswer, shape.replace("{r}", whole));
      }),
    );
  });

  it("leaves a one-cell range on a sheet the workbook lacks to the call, which reads it only when chosen", () => {
    const formulas = ["=SUM(IF(FALSE,Missing!A1:A1,7))", "=SUM(IFERROR((Missing!A1:A1),9))", "=SUM(IFNA(IF(FALSE,(Missing!A1:A1),A1),9))"];
    assert.deepEqual(answersOnS([...formulas, "=IF(TRUE,Missing!A1:A1)", "=IFNA((Missing!A1:A1),0)"]), [7, 9, 1, "#REF!", "#REF!"]);
  });

  it("draws once a fallback a missing sheet's #REF! chooses", () => {
    const rand = functionRegistry.get("RAND");
    assert.ok(rand);
    const taken: number[] = [];
    functionRegistry.register({ ...rand, handler: () => (taken.push(1), DRAW) });
    try {
      assert.deepEqual(answersOnS(["=SUM(IFERROR((Missing!A1:A1),RAND()))", "=SUM(IFERROR(IF(TRUE,Missing!A1:A1),RAND()))"]), [DRAW, DRAW]);
      assert.equal(taken.length, 2);
    } finally {
      functionRegistry.register(rand);
    }
  });
});
