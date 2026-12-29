// What a missing sheet's shadow (#870) does not reach: references it leaves as written answer as before, no written
// name reaches a shadow, and a workbook in any shape the engine reads is read alike.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { SheetData } from "../../src/engine/types.ts";

const SHADOW_OF_MISSING = "\uFFFFMissing";

/** What a cell of the first sheet shows, the sheets calculated as a workbook. */
const shown = (sheets: SheetData[], at: readonly [number, number] = [0, 0]): unknown =>
  new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data[at[0]]?.[at[1]];
const alone = (formula: string): unknown => shown([{ name: "S", data: [[{ v: formula }]] }]);
const besideFirst = (formula: string): unknown =>
  shown([
    { name: "S", data: [[{ v: formula }]] },
    { name: "First", data: [[{ v: 1 }]] },
  ]);

describe("a missing sheet's reference no shadow reads", () => {
  it("answers as before in a span, at one end of a range on two sheets, or on another workbook's sheet", () => {
    assert.equal(besideFirst("=IFERROR(COUNT(First:Missing!A1),7)"), 0);
    assert.equal(besideFirst("=IFERROR(COUNT(First!A1:Missing!A1),7)"), 0);
    assert.equal(alone("=IFERROR(COUNT('[Book.xlsx]Missing'!A1),7)"), 7);
    assert.equal(alone("=IFERROR(COUNT(Missing!XFD1:XFD4096),7)"), 7);
  });

  it("answers as before where the reference is one end of a longer one: a span, a trimmed range, a sheet repeated", () => {
    assert.equal(besideFirst("=IFERROR(COUNTA(First:Q1!A1),7)"), 7);
    assert.equal(
      shown(
        [
          { name: "S", data: [[{ v: "=IFERROR(Else!A1,0)" }, { v: "=IFERROR(COUNTA(First:Q1!A1),7)" }]] },
          { name: "First", data: [[{ v: 1 }]] },
        ],
        [0, 1],
      ),
      7,
    );
    ["=IFERROR(ROWS(Missing!A1:.A2),7)", "=IFERROR(ROWS(Missing!A1.:A2),7)", "=IFERROR(COUNT(Q1!A1:Q1!B2),7)", "=IFERROR(ROWS('ß'!A1:'SS'!B2),7)"].forEach(
      (formula) => assert.equal(alone(formula), 7, formula),
    );
    assert.equal(shown([{ name: "S", data: [[{ v: "=IFERROR(ISBLANK(OFFSET(Missing!A1,0,1)),7)" }, { v: "=IFERROR(COUNT(Missing!A1:Q1!A1),7)" }]] }]), true);
  });
});

describe("a missing sheet's reference where the shadow stops", () => {
  it("reads a span ending where intersection or SINGLE wraps a caught cell over the tabs alone, as before", () => {
    const tabs = (formula: string, before = ""): unknown =>
      shown(
        [
          { name: "S", data: [[{ v: before }, { v: formula }]] },
          { name: "Err", data: [[{ v: "=Missing!A1" }]] },
          ...["First", "Next", "After"].map((name) => ({ name, data: [[{ v: 1 }]] })),
        ],
        [0, 1],
      );
    ["=IFERROR(COUNTA('First':@Missing!A1),7)", "=IFERROR(COUNTA('First':@(Missing!A1)),7)", "=IFERROR(COUNTA('First':SINGLE(Missing!A1)),7)"].forEach(
      (formula) => {
        assert.equal(tabs(formula), 1, formula);
        assert.equal(tabs(formula, "=IFERROR(Other!A1,7)"), 1, formula);
      },
    );
  });

  it("finds a caught cell after a division or a spill, spaced or not", () => {
    const pair = (first: string): unknown => shown([{ name: "S", data: [[{ v: first }, { v: "=IFERROR(ISBLANK(OFFSET(Missing!A1,0,1)),7)" }]] }], [0, 1]);
    ["=IFERROR(#N/A/Missing!B1,7)", "=IFERROR(#N/A/ Missing!B1,7)", "=IFERROR(A2#/Missing!B1,7)"].forEach((first) => assert.equal(pair(first), false, first));
    const overCap = shown([{ name: "S", data: [[{ v: "=IFERROR(#N/A/Missing!XFD2,7)" }, { v: "=IFERROR(COUNT(Missing!A1),7)" }]] }], [0, 1]);
    assert.equal(overCap, 7);
  });

  it("keeps a pivot whose source names a shadow off it", () => {
    const pivot = {
      anchor: { row: 2, col: 0 },
      source: `'${SHADOW_OF_MISSING}'!A1:B2`,
      rows: ["x"],
      columns: [],
      values: ["y"],
      functions: ["SUM"],
      filters: [],
    };
    const sheet: SheetData = { name: "S", data: [[{ v: "=IFERROR(Missing!A1:B2,7)" }]] };
    Reflect.set(sheet, "pivots", [pivot]);
    assert.equal(shown([sheet], [2, 0]), "#REF!");
  });
});

describe("a missing sheet's reference left as written, and the workbooks given beside it", () => {
  it("leaves a range whose end is wrapped in brackets or a read-away call as written", () => {
    const answerOf = (v: string): unknown => new SpreadsheetEngine().calculate({ name: "S", data: [[{ v }]] }).data[0]?.[0];
    assert.deepEqual(
      ["Missing!A1:(Missing!A2)", "(Missing!A1):Missing!A2", "Missing!A1:SINGLE(Missing!A2)", "((Missing!A1)):Missing!A2"].map((range) =>
        answerOf(`=IFERROR(COUNTA(${range}),7)`),
      ),
      [7, 7, 7, 7],
    );
    assert.equal(answerOf("=IFERROR(COUNTA((Missing!A1)),7)"), 1);
  });

  it("calculates a sheet without a name as before when no formula catches a missing sheet", () => {
    const unnamed: unknown = { data: [[{ v: "=1+2" }]] };
    const isSheet = (value: unknown): value is SheetData => typeof value === "object" && value !== null;
    assert.ok(isSheet(unnamed));
    assert.equal(new SpreadsheetEngine().calculate(unnamed).data[0]?.[0], 3);
  });

  it("reads a missing sheet named longer than Excel allows as before, with no shadow", () => {
    const LONGEST = 31;
    const answerOf = (name: string): unknown =>
      new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: `=IFERROR(COUNTA('${name}'!A1:A2),7)` }]] }).data[0]?.[0];
    assert.deepEqual([answerOf("M".repeat(LONGEST)), answerOf("M".repeat(LONGEST + 1)), answerOf("\u{1F600}".repeat(LONGEST))], [2, 7, 2]);
  });

  it("counts every tab and no shadow when many tabs sit beside a missing sheet of the longest name", () => {
    const LONGEST = 31;
    const TABS = 500;
    const tabs: SheetData[] = Array.from({ length: TABS }, (_, at) => ({ name: `T${at}`, data: [[{ v: 1 }]] }));
    const sheet: SheetData = { name: "S", data: [[{ v: "=SHEETS()" }, { v: `=IFERROR(COUNTA('${"M".repeat(LONGEST)}'!A1:A2),7)` }]] };
    assert.deepEqual(new SpreadsheetEngine().calculate(sheet, [sheet, ...tabs]).data[0], [TABS + 1, 2]);
  });

  it("reads the sheet calculated for the mark even when the list given leaves it out", () => {
    const calculated: SheetData = { name: "S", data: [[{ v: `=FORMULATEXT('${SHADOW_OF_MISSING}'!A1)` }]] };
    const other: SheetData = { name: "T", data: [[{ v: "=IFERROR(Missing!A1,1)" }]] };
    assert.equal(new SpreadsheetEngine().calculate(calculated, [other]).data[0]?.[0], "#REF!");
    assert.equal(new SpreadsheetEngine().calculate(calculated, [calculated, other]).data[0]?.[0], "#REF!");
  });
});

describe("a missing sheet's reference on a shadow", () => {
  it("reads a range whose ends spell the missing sheet in two cases on its shadow", () => {
    assert.equal(alone("=IFERROR(ROWS(Missing!A1:missing!B2),7)"), 2);
  });

  it("reads a defined name's missing reference as written, whatever else catches the missing sheet", () => {
    const names = [{ name: "Foo", refersTo: "=Missing!A1" }];
    assert.equal(shown([{ name: "S", names, data: [[{ v: "=IFERROR(COUNT(Foo),7)" }]] }]), 7);
    assert.equal(shown([{ name: "S", names, data: [[{ v: "=IFERROR(COUNT(Foo),7)" }, { v: "=IFERROR(Missing!A1,1)" }]] }]), 7);
  });

  it("reads a caught cell after a table column written with escapes", () => {
    const table = (header: string, written: string): SheetData[] => [
      { name: "S", tables: [{ name: "T", range: "A1:A2" }], data: [[{ v: header }, { v: `=IFERROR(SUM(T[${written}])+COUNT(Missing!A1),7)` }], [{ v: 3 }]] },
    ];
    assert.equal(shown(table("Q#1", "Q'#1"), [0, 1]), 3);
    assert.equal(shown(table("A]B", "A']B"), [0, 1]), 3);
    const quoted: SheetData[] = [
      {
        name: "S",
        tables: [{ name: "T", range: "A1:A2" }],
        data: [[{ v: 'Size"' }, { v: '=IFERROR(SUM(T[Size"])+COUNT(Missing!B1),7)' }, { v: "=IFERROR(ISBLANK(OFFSET(Missing!A1,0,1)),7)" }], [{ v: 3 }]],
      },
    ];
    assert.deepEqual([shown(quoted, [0, 1]), shown(quoted, [0, 2])], [3, false]);
  });

  it("reads a missing sheet named like a cell as any other, and the sheet itself where it exists", () => {
    assert.equal(alone("=IFERROR(COUNT(Q1!A1),7)"), 0);
    assert.equal(
      shown([
        { name: "S", data: [[{ v: "=IFERROR(COUNT(Q1!A1),7)" }]] },
        { name: "Q1", data: [[{ v: 42 }]] },
      ]),
      1,
    );
  });

  it("reads around a caught cell only the cells IFERROR catches, whatever else reads the missing sheet", () => {
    assert.equal(alone("=IFERROR(ISBLANK(OFFSET(Missing!A1,1,0)),7)"), true);
    assert.equal(shown([{ name: "S", data: [[{ v: "=IFERROR(ISBLANK(OFFSET(Missing!A1,1,0)),7)" }, { v: "=Missing!A2" }]] }]), true);
  });

  it("tells a caught cell's formula as its reference written plainly", () => {
    assert.equal(alone("=IFERROR(FORMULATEXT(Missing!$A$1),7)"), "=Missing!A1");
  });

  it("leaves a database call's computed criteria whose records move the caught cell as written, wherever other cells read it", () => {
    const criteria = (c1: string) => [
      [{ v: "amount" }, { v: "test" }, { v: c1 }],
      [{ v: 10 }, { v: "=IFERROR(COUNT(Missing!A1),7)=0" }],
      [{ v: 20 }],
      [{ v: "=DSUM(A1:A3,1,B1:B2)" }],
    ];
    ["", "=Missing!A2", "=IFERROR(Missing!A2,0)"].forEach((c1) => assert.equal(shown([{ name: "S", data: criteria(c1) }], [3, 0]), 0, c1));
  });
});

describe("a missing sheet's shadow, kept apart from the workbook", () => {
  it("names no shadow in a reported error", () => {
    const sheets: SheetData[] = [{ name: "S", data: [[{ v: "=COUNTIF(IFERROR(Missing!A1,Other!A1)+RAND(),1)" }]] }];
    const reported = JSON.stringify(new SpreadsheetEngine().calculateWorkbook(sheets));
    assert.equal(reported.includes("IFERROR('Missing'!A1,Other!A1)"), true);
    assert.equal(reported.includes("\uffff") || reported.includes(SHADOW_OF_MISSING.charAt(0)), false);
  });

  it("is reached by no text naming it", () => {
    [`=ISREF(INDIRECT("'${SHADOW_OF_MISSING}'!A1"))`, `=ISREF(INDIRECT("'"&UNICHAR(65535)&"Missing'!A1"))`].forEach((formula) =>
      assert.equal(shown([{ name: "S", data: [[{ v: formula }, { v: "=IFERROR(Missing!A1,1)" }]] }]), false, formula),
    );
    assert.equal(shown([{ name: "S", data: [[{ v: `=FORMULATEXT('${SHADOW_OF_MISSING}'!A1)` }, { v: "=IFERROR(Missing!A1,1)" }]] }]), "#REF!");
  });

  it("gives way to a sheet of the workbook spelled as it would be, which is read and counted", () => {
    const sheets = [
      { name: "S", data: [[{ v: "=IFERROR(Missing!A1,1)" }, { v: "=SHEETS()" }]] },
      { name: SHADOW_OF_MISSING, data: [[{ v: "=42" }]] },
    ];
    assert.equal(shown(sheets), 1);
    assert.equal(shown(sheets, [0, 1]), 2);
  });
});

describe("a workbook written past the sheet type, beside a caught missing sheet", () => {
  // As a caller handing the engine a model's output may write it.
  const written = (data: unknown, names?: unknown): SheetData => {
    const sheet: SheetData = { name: "S", data: [] };
    Reflect.set(sheet, "data", data);
    Reflect.set(sheet, "names", names);
    return sheet;
  };

  it("is read as the engine reads it", () => {
    assert.equal(shown([written([{ v: 1 }, { v: "=1+1" }])], [0, 1]), 2);
    assert.equal(shown([written([{ v: "=IFERROR(COUNT(Missing!A1),7)" }, { v: "=1+1" }])]), 0);
    const caught = { name: "T", data: [[{ v: "=IFERROR(Missing!A1,1)" }]] };
    [written(null), written([[{ v: 1 }]], [null]), written([[{ v: 1 }]], {})].forEach((sheet) =>
      assert.equal(new SpreadsheetEngine().calculateWorkbook([sheet, caught])[1]?.data[0]?.[0], 1),
    );
  });
});

describe("a missing sheet's shadow, kept from what reads past a sheet's plain fields", () => {
  it("keeps a pivot whose source a getter gives off a shadow", () => {
    class GetterPivot {
      anchor = { row: 2, col: 0 };
      rows = ["x"];
      columns: string[] = [];
      values = ["y"];
      functions = ["SUM"];
      filters: unknown[] = [];
      get source(): string {
        return `'${SHADOW_OF_MISSING}'!A1:B2`;
      }
    }
    const sheet: SheetData = { name: "S", data: [[{ v: "=IFERROR(Missing!A1:B2,7)" }]] };
    Reflect.set(sheet, "pivots", [new GetterPivot()]);
    assert.equal(shown([sheet], [2, 0]), "#REF!");
  });

  it("reads INDIRECT's text writing the mark as a missing sheet's reference, whether or not a cell catches one", () => {
    const answers = (named: string, beside: string): unknown => {
      const calculated = new SpreadsheetEngine().calculateWorkbook([
        { name: "S", data: [[{ v: `=COUNTA(INDIRECT("'"&UNICHAR(65535)&"${named}'!A1"))` }, { v: beside }]] },
      ])[0];
      return [calculated?.data[0]?.[0], calculated?.errors?.length ?? 0];
    };
    ["Unrelated", "Missing", "missing"].forEach((named) => assert.deepEqual(answers(named, "=IFERROR(Missing!A1,7)"), answers(named, "1"), named));
  });

  it("leaves an implicit intersection over a range a call ends as written", () => {
    assert.equal(alone("=IFERROR(ROWS(@Missing!A1:INDEX(Missing!A2,1)),7)"), 7);
    assert.equal(alone("=IFERROR(COUNTA(@Missing!A1:INDEX(S!B1,1)),7)"), 2);
  });
});
