// Defined names (Excel's Name Manager): a sheet's `names` give a reference, a constant, a formula or a LAMBDA a name
// every formula of the workbook (or of one sheet) may use. Excel's recorded answers for names holding unions, Excel's
// naming rules, scope, shadowing, recursion and circular names. Rerun the generated check with DEFINED_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { MAX_NAME_CHARACTERS, definitionBody, nameSpellingProblem, nameTableOf } from "../../src/engine/definedNames.ts";
import { cellPosition, hasRecordedFields } from "./recordedExcelCases.ts";
import { referenceCases } from "./referenceFixture.ts";
import { assertRelativelyClose } from "./closeness.ts";
import { pick, seededRandom } from "./seededRandom.ts";

type Written = string | number | boolean | null;

/** A sheet of `rows` (row-major) defining `names`. */
const sheetOf = (name: string, rows: Written[][], names: DefinedNameSpec[] = []): SheetData => ({
  name,
  data: rows.map((row) => row.map((v) => ({ v }))),
  ...(names.length === 0 ? {} : { names }),
});

/** The workbook calculated: sheet `sheet`'s value at `address`. */
const valueIn = (sheets: SheetData[], sheet: number, address: string): CellValue => {
  const { row, col } = cellPosition(address);
  return new SpreadsheetEngine().calculateWorkbook(sheets)[sheet]?.data[row]?.[col] ?? null;
};

const DATA: Written[][] = [
  [4, 6],
  [8, 1],
  [3, 0],
];

/** What `formula` answers in A4 under DATA on Sheet1, with `names` defined there. */
const answer = (formula: string, names: DefinedNameSpec[]): CellValue => valueIn([sheetOf("Sheet1", [...DATA, [formula]], names)], 0, "A4");

const workbookName = (name: string, refersTo: string): DefinedNameSpec => ({ name, refersTo });

interface UnionCase {
  id: string;
  formula: string;
  names: Record<string, string>;
  setup: Record<string, Written>;
  expect: Written;
  /** A union across sheets, which the engine reads differently from Excel whether or not a name holds it. */
  unionAcrossSheets?: boolean;
}

const isUnionCase = (value: unknown): value is UnionCase => hasRecordedFields(value, ["id", "formula", "names", "setup", "expect"]);

const UNION_GRID_ROWS = 4;
const UNION_GRID_COLUMNS = 26;
const blankGrid = (): Written[][] => Array.from({ length: UNION_GRID_ROWS }, () => Array.from({ length: UNION_GRID_COLUMNS }, (): Written => ""));

/** A recorded case's workbook: Sheet1 and Sheet2 with its setup cells, the formula in Z1 of Sheet1, its names on Sheet1. */
function recordedWorkbook(recorded: UnionCase): SheetData[] {
  const sheets = { Sheet1: blankGrid(), Sheet2: blankGrid() };
  Object.entries({ ...recorded.setup, Z1: recorded.formula }).forEach(([address, value]) => {
    const [sheet, cell] = address.includes("!") ? address.split("!") : ["Sheet1", address];
    const { row, col } = cellPosition(cell ?? "A1");
    const rows = sheet === "Sheet2" ? sheets.Sheet2 : sheets.Sheet1;
    const line = rows[row];
    if (line) line[col] = value;
  });
  const names = Object.entries(recorded.names).map(([name, refersTo]) => workbookName(name, refersTo));
  return [sheetOf("Sheet1", sheets.Sheet1, names), sheetOf("Sheet2", sheets.Sheet2)];
}

describe("Excel's recorded answers for workbook names (formulon name_union, Mac ja-JP)", () => {
  const cases = referenceCases("defined-name-union-excel.json", isUnionCase);
  cases
    .filter((recorded) => recorded.unionAcrossSheets === true)
    .forEach((recorded) => {
      it(`${recorded.id}: ${recorded.formula} answers what the union written out answers`, () => {
        const [name = "", refersTo = ""] = Object.entries(recorded.names)[0] ?? [];
        const writtenOut = { ...recorded, names: {}, formula: recorded.formula.replace(name, `(${refersTo.slice(1)})`) };
        assert.deepEqual(valueIn(recordedWorkbook(recorded), 0, "Z1"), valueIn(recordedWorkbook(writtenOut), 0, "Z1"));
      });
    });
  cases
    .filter((recorded) => recorded.unionAcrossSheets !== true)
    .forEach((recorded) => {
      it(`${recorded.id}: ${recorded.formula}`, () => {
        const actual = valueIn(recordedWorkbook(recorded), 0, "Z1");
        if (typeof recorded.expect === "number") assertRelativelyClose(actual, recorded.expect, recorded.id);
        else assert.equal(actual, recorded.expect, recorded.id);
      });
    });
});

describe("a defined name's spelling (Microsoft: Define and use names in formulas)", () => {
  it("accepts a letter or _ first, then letters, digits, . and _", () => {
    ["Sales", "_total", "Tax.Rate", "税率", "x", "Q1_2024", "A", "RC2D", "XFE1", "a".repeat(MAX_NAME_CHARACTERS)].forEach((name) =>
      assert.equal(nameSpellingProblem(name), null, name),
    );
  });

  it("refuses a digit or . first, spaces and other characters, and a name past the length limit", () => {
    ["1st", ".x", "my name", "a-b", "a$b", "", "\\path", "a".repeat(MAX_NAME_CHARACTERS + 1)].forEach((name) =>
      assert.notEqual(nameSpellingProblem(name), null, name),
    );
  });

  it("refuses a name that reads as a cell reference, R or C alone, TRUE, FALSE and the engine's own calls", () => {
    ["A1", "xfd1048576", "$A$1", "R1C1", "RC", "R1", "C3", "r", "C", "TRUE", "false", "LET.VALUE", "LAMBDA.APPLY"].forEach((name) =>
      assert.notEqual(nameSpellingProblem(name), null, name),
    );
  });

  it("reads a definition without = as a constant, and with = as a formula's body", () => {
    assert.equal(definitionBody("0.08"), "0.08");
    assert.equal(definitionBody("TRUE"), "TRUE");
    assert.equal(definitionBody('say "hi"'), '"say ""hi"""');
    assert.equal(definitionBody(" =Inputs!$B$1 "), "Inputs!$B$1");
  });

  it("reads a constant written as a number as a cell reads it, and a code as text", () => {
    assert.equal(definitionBody("1,200"), "1200");
    assert.equal(definitionBody("25%"), "0.25");
    assert.equal(definitionBody("-.5"), "-0.5");
    assert.equal(definitionBody("007"), '"007"');
    assert.equal(definitionBody("12abc"), '"12abc"');
    assert.equal(answer("=ISNUMBER(X)*X", [workbookName("X", "1,200")]), 1200);
    assert.equal(answer("=ISTEXT(Code)", [workbookName("Code", "007")]), true);
  });

  it("keeps the first of two names spelled alike in one scope, and reports the second, an invalid name and an empty one", () => {
    const table = nameTableOf(
      [
        { name: "S1", names: [workbookName("Tax", "=1"), workbookName("tax", "=2"), workbookName("A1", "=3"), workbookName("Empty", "=")] },
        { name: "S2", names: [workbookName("TAX", "=4"), { name: "Tax", refersTo: "=5", scope: "sheet" }] },
      ],
      () => false,
    );
    assert.equal(table.workbook.get("TAX")?.body, "1");
    assert.equal(table.sheets.get("S2")?.get("TAX")?.body, "5");
    assert.deepEqual(
      table.problems.map(({ name, sheet }) => `${sheet}:${name}`),
      ["S1:tax", "S1:A1", "S1:Empty", "S2:TAX"],
    );
  });

  it("skips entries that are not { name, refersTo, scope? }", () => {
    const table = nameTableOf([{ name: "S", names: [{ name: "x" }, 3, { name: "y", refersTo: "=1", scope: "book" }, workbookName("z", "=2")] }], () => false);
    assert.deepEqual([...table.workbook.keys()], ["Z"]);
  });
});

describe("a defined name in a formula", () => {
  it("stands for a range, a cell, a constant, a formula and a LAMBDA, in any case", () => {
    const names = [
      workbookName("Sales", "=Sheet1!$A$1:$A$3"),
      workbookName("First", "=Sheet1!$B$1"),
      workbookName("TaxRate", "0.08"),
      workbookName("Total", "=SUM(Sheet1!$A$1:$B$3)"),
      workbookName("Taxed", "=LAMBDA(x, x * (1 + TaxRate))"),
    ];
    assert.equal(answer("=SUM(Sales)", names), 15);
    assert.equal(answer("=sum(sales)+FIRST", names), 21);
    assert.equal(answer("=Total", names), 22);
    assert.equal(answer("=Taxed(100)", names), 108);
    assert.equal(answer("=ROWS(Sales)*10+COLUMNS(Sales)", names), 31);
    assert.equal(answer("=INDEX(Sales,2)", names), 8);
    assert.equal(answer('="rate "&TaxRate', names), "rate 0.08");
  });

  it("is read by INDIRECT when its text spells a name for a reference, and is #REF! there for any other definition", () => {
    const names = [workbookName("Sales", "=Sheet1!$A$1:$A$3"), workbookName("Column", "=B:B"), workbookName("TaxRate", "0.08")];
    assert.equal(answer('=SUM(INDIRECT("Sales"))', names), 15);
    assert.equal(answer('=SUM(INDIRECT("sales"))', names), 15);
    assert.equal(answer('=SUM(INDIRECT("Column"))', names), 7);
    assert.equal(answer('=INDIRECT("TaxRate")', names), "#REF!");
    assert.equal(answer('=INDIRECT("B1")', names), 6);
  });

  it("is read by INDIRECT in R1C1 mode too, where the a1 flag changes only how a cell reference is read", () => {
    const names = [workbookName("Sales", "=Sheet1!$A$1:$A$3"), workbookName("TaxRate", "0.08")];
    assert.equal(answer('=SUM(INDIRECT("Sales", FALSE))', names), 15);
    assert.equal(answer('=INDIRECT("TaxRate", FALSE)', names), "#REF!");
    assert.equal(answer('=INDIRECT("R1C2", FALSE)', names), 6);
  });

  it("is read by an array formula (Ctrl+Shift+Enter), whose answer fills its range", () => {
    const sheet: SheetData = {
      ...sheetOf("Sheet1", [...DATA, ["=Sales*Rate"]], [workbookName("Sales", "=Sheet1!$A$1:$A$3"), workbookName("Rate", "2")]),
      arrayFormulas: ["A4:A6"],
    };
    assert.deepEqual(
      ["A4", "A5", "A6"].map((address) => valueIn([sheet], 0, address)),
      [8, 16, 6],
    );
  });
});

describe("a defined name in a formula", () => {
  it("is #NAME? when nothing defines it, when its definition is refused, and once it is removed", () => {
    assert.equal(answer("=Missing*2", [workbookName("Present", "=1")]), "#NAME?");
    assert.equal(answer("=A1B", [workbookName("A1", "=1")]), "#NAME?");
    assert.equal(answer("=SUM(Sales)", [workbookName("Sales", "=Sheet1!$A$1:$A$3")]), 15);
    assert.equal(answer("=SUM(Sales)", []), "#NAME?");
  });

  it("leaves text in quotes, a sheet name before ! and an error literal alone", () => {
    const names = [workbookName("Sheet1", "=99"), workbookName("NA", "=5"), workbookName("x", "=2")];
    assert.equal(answer('="x"&x', names), "x2");
    assert.equal(answer("=Sheet1!A1+x", names), 6);
    assert.equal(answer("=ISNA(#N/A)", names), true);
  });

  it("is shadowed by a LET name and a LAMBDA parameter of the same spelling", () => {
    const names = [workbookName("Rate", "=10")];
    assert.equal(answer("=LET(Rate, 2, Rate*3)", names), 6);
    assert.equal(answer("=LAMBDA(Rate, Rate+1)(4)", names), 5);
    assert.equal(answer("=LET(x, Rate, LET(Rate, 1, x+Rate))", names), 11);
    assert.equal(answer("=SUM(MAP(A1:A3, LAMBDA(Rate, Rate*2)))", names), 30);
  });

  it("spelled as a built-in function is the name where it is not called, and the function where it is", () => {
    const names = [workbookName("Rate", "=2"), workbookName("Sum", "=Sheet1!$A$1")];
    assert.equal(answer("=Rate*3", names), 6);
    assert.equal(answer("=SUM(Sum, 1)", names), 5);
    assert.equal(answer("=MAX(1, 2)", [workbookName("Max", "=Nowhere")]), 2);
    assert.ok(Math.abs(Number(answer("=RATE(10,-100,800)", names)) - 0.042775) < 1e-6);
  });
});

describe("a defined name in a formula", () => {
  it("spelled as a column is the column at an end of a column range, and the name elsewhere", () => {
    const columns = [
      sheetOf(
        "Inputs",
        [
          [1, 2],
          [3, 4],
        ],
        [workbookName("A", "=99"), workbookName("B", "=1"), { name: "D", refersTo: "=5", scope: "sheet" }],
      ),
      sheetOf("Use", [
        [10, 20, "=SUM(A:A)", "=A+SUM(A : B)"],
        [30, 40, "=SUM(Inputs!A:A)", "=SUM(Inputs!D:D)"],
        [null, null, "=A", "=Inputs!D"],
      ]),
    ];
    assert.equal(valueIn(columns, 1, "C1"), 40);
    assert.equal(valueIn(columns, 1, "D1"), 99 + 100);
    assert.equal(valueIn(columns, 1, "C2"), 4);
    assert.equal(valueIn(columns, 1, "D2"), 0);
    assert.equal(valueIn(columns, 1, "C3"), 99);
    assert.equal(valueIn(columns, 1, "D3"), 5);
  });

  it("refuses a LAMBDA bound to a built-in function's spelling", () => {
    const table = nameTableOf([{ name: "S", names: [workbookName("ABS", "=LAMBDA(x, x)")] }], (name) => name.toUpperCase() === "ABS");
    assert.equal(table.workbook.size, 0);
    assert.equal(table.problems.length, 1);
  });
});

const book = (): SheetData[] => [
  sheetOf("Inputs", [[100], ["=Rate"], ["=Local"], ["=Inputs!Local"]], [workbookName("Rate", "=B1"), { name: "Local", refersTo: "=7", scope: "sheet" }]),
  sheetOf("Report", [[0, 3], ["=Rate"], ["=Local"], ["=Inputs!Local"], ["=Report!Local"]], [{ name: "Rate", refersTo: "=1", scope: "sheet" }]),
  sheetOf("Other", [["=Rate"], ["=Local"], ["=Inputs!Local*2"]]),
];

describe("a defined name's scope", () => {
  it("is the workbook's from any sheet, and a sheet's own from that sheet, winning over the workbook's", () => {
    assert.equal(valueIn(book(), 1, "A2"), 1);
    assert.equal(valueIn(book(), 2, "A1"), 0);
    assert.equal(valueIn(book(), 0, "A3"), 7);
    assert.equal(valueIn(book(), 1, "A3"), "#NAME?");
    assert.equal(valueIn(book(), 2, "A2"), "#NAME?");
  });

  it("reaches another sheet's own name written Sheet!Name, and no workbook name that way", () => {
    assert.equal(valueIn(book(), 1, "A4"), 7);
    assert.equal(valueIn(book(), 2, "A3"), 14);
    assert.equal(valueIn(book(), 0, "A4"), 7);
    assert.equal(valueIn(book(), 1, "A5"), "#NAME?");
  });

  it("reads a reference written without a sheet on the sheet holding the name", () => {
    // Rate on Inputs is =B1: Inputs!B1, which is blank, from every sheet.
    assert.equal(valueIn(book(), 0, "A2"), 0);
    const moved = [
      sheetOf("Inputs", [[5, 9]], [workbookName("Second", "=B1"), workbookName("Pair", "=A1:B1")]),
      sheetOf("Use", [[1, 2], ["=Second"], ["=SUM(Pair)"]]),
    ];
    assert.equal(valueIn(moved, 1, "A2"), 9);
    assert.equal(valueIn(moved, 1, "A3"), 14);
  });
});

describe("a defined name's scope", () => {
  it("puts whole columns and rows on the sheet holding the name, and leaves a call spelled as a cell alone", () => {
    const lines = [
      sheetOf(
        "Inputs",
        [
          [100, 2],
          [0, 3],
        ],
        [workbookName("Column", "=SUM(B:B)"), workbookName("Row", "=SUM(1:1)"), workbookName("Digits", "=LOG10(A1)")],
      ),
      sheetOf("Use", [[1, 1], ["=Column"], ["=Row"], ["=Digits"]]),
    ];
    assert.equal(valueIn(lines, 1, "A2"), 5);
    assert.equal(valueIn(lines, 1, "A3"), 102);
    assert.equal(valueIn(lines, 1, "A4"), 2);
    const spaced = [
      sheetOf(
        "Inputs",
        [
          [1, 3],
          [2, 4],
        ],
        [workbookName("Column", "=SUM(B : B)"), workbookName("Row", "=SUM(1 : 1)")],
      ),
      sheetOf("Use", [[9, 9], ["=Column"], ["=Row"]]),
    ];
    assert.equal(valueIn(spaced, 1, "A2"), 7);
    assert.equal(valueIn(spaced, 1, "A3"), 4);
  });

  it("leaves a name the definition's scope does not hold undefined, whichever sheet uses the definition", () => {
    const sheets = [
      sheetOf("S", [["=W(1)", "=Plus"]], [{ name: "L", refersTo: "=2", scope: "sheet" }, workbookName("W", "=LAMBDA(x, x+L)"), workbookName("Plus", "=L+1")]),
      sheetOf("T", [["=W(1)", "=Rated"]], [{ name: "L", refersTo: "=5", scope: "sheet" }, workbookName("Rated", "=ROUND(RATE(10,-100,800), 2)")]),
      sheetOf("U", [[0]], [{ name: "Rate", refersTo: "=1", scope: "sheet" }]),
    ];
    assert.equal(valueIn(sheets, 0, "A1"), "#NAME?");
    assert.equal(valueIn(sheets, 0, "B1"), "#NAME?");
    assert.equal(valueIn(sheets, 1, "A1"), "#NAME?");
    assert.equal(valueIn(sheets, 1, "B1"), 0.04);
  });
});

describe("a defined name's scope", () => {
  it("reads a 3-D reference in a definition across its sheets, and puts only its sheetless references on the holding sheet", () => {
    const sheets = [
      sheetOf("Jan", [[1, 10]], [workbookName("Quarter", "=SUM(Jan:Mar!A1)"), workbookName("Plus", "=SUM(Jan:Mar!A1)+B1"), workbookName("Cols", "=SUM(A:B)")]),
      sheetOf("Feb", [[2]], []),
      sheetOf("Mar", [[3], ["=Quarter", "=Plus", "=Cols"]], []),
    ];
    assert.equal(valueIn(sheets, 2, "A2"), 6);
    assert.equal(valueIn(sheets, 2, "B2"), 16);
    assert.equal(valueIn(sheets, 2, "C2"), 11);
  });

  it("calls a sheet's own LAMBDA calling itself from another sheet, and not a name of the same spelling there", () => {
    const sheets = [
      sheetOf("Inputs", [[0]], [{ name: "Tally", refersTo: "=LAMBDA(n, IF(n<1, 0, 1+Tally(n-1)))", scope: "sheet" }]),
      sheetOf("Use", [["=Inputs!Tally(3)"]], [{ name: "Tally", refersTo: "=LAMBDA(n, 100)", scope: "sheet" }]),
    ];
    assert.equal(valueIn(sheets, 1, "A1"), 3);
  });

  it("calls a sheet's own LAMBDA calling itself with spaces before its bracket, from another sheet", () => {
    ["Tally (n-1)", "Tally  (n-1)", "Tally\n(n-1)"].forEach((call) => {
      const sheets = [
        sheetOf("Inputs", [[0]], [{ name: "Tally", refersTo: `=LAMBDA(n, IF(n<1, 0, 1+${call}))`, scope: "sheet" }]),
        sheetOf("Use", [["=Inputs!Tally(3)", "=Inputs!Tally(2)"]], [{ name: "Tally", refersTo: "=LAMBDA(n, 100)", scope: "sheet" }]),
      ];
      assert.equal(valueIn(sheets, 1, "A1"), 3, call);
      assert.equal(valueIn(sheets, 1, "B1"), 2, call);
    });
  });

  it("reads the names a definition uses in the definition's own scope", () => {
    const sheets = [
      sheetOf("A", [["=Shown"]], [workbookName("Shown", "=Base*2"), workbookName("Base", "=10")]),
      sheetOf("B", [["=Shown"], ["=Base"]], [{ name: "Base", refersTo: "=1", scope: "sheet" }]),
    ];
    assert.equal(valueIn(sheets, 1, "A1"), 20);
    assert.equal(valueIn(sheets, 1, "A2"), 1);
    const heldBeside = [
      sheetOf("A", [["=Shown"]], [workbookName("Base", "=10")]),
      sheetOf("B", [["=Shown"]], [workbookName("Shown", "=Base*2"), { name: "Base", refersTo: "=1", scope: "sheet" }]),
    ];
    assert.equal(valueIn(heldBeside, 0, "A1"), 20);
    assert.equal(valueIn(heldBeside, 1, "A1"), 20);
  });
});

// Deeper than half the recursion limit: reached only when each call counts one level.
const DEEP_CALLS = 150;
// Far above what the two calls below take, and far below the time an argument re-bracketed at every level took.
const ENDLESS_CALLS_BUDGET_MS = 10_000;

describe("a named LAMBDA calling itself, and a circular name", () => {
  const names = [
    workbookName("Factorial", "=LAMBDA(n, IF(n<2, 1, n*Factorial(n-1)))"),
    workbookName("Forever", "=LAMBDA(x, Forever(x))"),
    workbookName("CountDown", "=LAMBDA(n, IF(n<1, 0, CountDown(n-1)))"),
    workbookName("IsEven", "=LAMBDA(n, IF(n=0, TRUE, IsOdd(n-1)))"),
    workbookName("IsOdd", "=LAMBDA(n, IF(n=0, FALSE, IsEven(n-1)))"),
    workbookName("Fwd", "=LAMBDA(n, Back(n))"),
    workbookName("Back", "=LAMBDA(n, Fwd(n))"),
    workbookName("Ping", "=Pong+1"),
    workbookName("Pong", "=Ping+1"),
    workbookName("Self", "=Self"),
    workbookName("UsesFact", "=Factorial(4)+1"),
  ];

  it("recurses to its base case, alone and through another named LAMBDA", () => {
    assert.equal(answer("=Factorial(5)", names), 120);
    assert.equal(answer("=Factorial(1)", names), 1);
    assert.equal(answer("=IsEven(10)", names), true);
    assert.equal(answer("=IsOdd(7)", names), true);
    // A call that is a whole IF branch counts one recursion level, not one for its brackets and one without.
    assert.equal(answer(`=CountDown(${DEEP_CALLS})`, names), 0);
    assert.equal(answer("=UsesFact", names), 25);
    assert.equal(answer("=SUM(MAP(A1:A2, Factorial))", names), 40344);
  });

  it("is #NUM! when it never reaches a base case, which IFERROR catches", { timeout: ENDLESS_CALLS_BUDGET_MS }, () => {
    assert.equal(answer("=Forever(1)", names), "#NUM!");
    assert.equal(answer("=Fwd(1)", names), "#NUM!");
    assert.equal(answer('=IFERROR(Forever(1), "deep")', names), "deep");
  });

  it("is #REF! for any other name that reaches itself", () => {
    assert.equal(answer("=Ping", names), "#REF!");
    assert.equal(answer("=Pong*2", names), "#REF!");
    assert.equal(answer("=Self", names), "#REF!");
  });
});

describe("an error literal is no LET name", () => {
  it("is read as its error beside a LET name spelled as its letters", () => {
    assert.equal(answer("=LET(N, 1, ISNA(#N/A))", []), true);
    assert.equal(answer("=LET(REF, 1, ISREF(#REF!))", []), false);
    assert.equal(answer("=LET(NAME, 1, ERROR.TYPE(#NAME?))", []), 5);
  });
});

// The generated check: a formula using names answers what the same formula answers with each name's definition
// written out in brackets, whatever the names hold and wherever they are used.
const GENERATED_CASES = 150;
const GRID_ROWS = 6;
const GRID_COLUMNS = 4;
const baseSeed = Number(process.env["DEFINED_NAME_SEED"] ?? Date.now() % 1_000_000);

const COLUMN_LETTERS = ["A", "B", "C", "D"];
const READERS = ["SUM(#)", "AVERAGE(#)", "MAX(#)", "MIN(#)", "COUNT(#)", "ROWS(#)", "COLUMNS(#)", "INDEX(#,1,1)", "SUMPRODUCT(#,#)", "#*2", "-#", '#&"x"'];

/** A generated range or cell on the grid, `$` signs chosen at random. */
function generatedReference(random: () => number): string {
  const corner = (): string => {
    const dollar = (): string => (random() < 0.5 ? "$" : "");
    return `${dollar()}${pick(random, COLUMN_LETTERS)}${dollar()}${1 + Math.floor(random() * GRID_ROWS)}`;
  };
  return random() < 0.4 ? corner() : `${corner()}:${corner()}`;
}

/** A generated definition: a reference, a constant or a formula over the grid. */
function generatedDefinition(random: () => number): string {
  const kind = random();
  if (kind < 0.5) return `Sheet1!${generatedReference(random)}`;
  if (kind < 0.75) return String(Math.round(random() * 100) / 10);
  return `SUM(Sheet1!${generatedReference(random)})`;
}

/** A generated grid of numbers, text and blanks. */
const generatedGrid = (random: () => number): Written[][] =>
  Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLUMNS }, (): Written => {
      const kind = random();
      if (kind < 0.7) return Math.round(random() * 200 - 50);
      return kind < 0.85 ? "t" : "";
    }),
  );

describe(`a formula using names answers as with the definitions written out (seed ${baseSeed})`, () => {
  it("over generated definitions and formulas", () => {
    Array.from({ length: GENERATED_CASES }, (_, index) => baseSeed + index).forEach((seed) => {
      const random = seededRandom(seed);
      const definitions = [generatedDefinition(random), generatedDefinition(random)];
      const reader = pick(random, READERS);
      const named = `=${reader.replaceAll("#", "First")}+0*COUNT(Second)`;
      const writtenOut = `=${reader.replaceAll("#", `(${definitions[0]})`)}+0*COUNT((${definitions[1]}))`;
      const grid = generatedGrid(random);
      const names = [workbookName("First", `=${definitions[0]}`), workbookName("second", `=${definitions[1]}`)];
      const withNames = valueIn([sheetOf("Sheet1", [...grid, [named]], names)], 0, `A${GRID_ROWS + 1}`);
      const without = valueIn([sheetOf("Sheet1", [...grid, [writtenOut]])], 0, `A${GRID_ROWS + 1}`);
      assert.deepEqual(withNames, without, `seed ${seed}: ${named} with First=${definitions[0]}, Second=${definitions[1]}`);
    });
  });
});

// The error literals' letters, each bound by a LET or a LAMBDA parameter beside the literal itself.
const ERROR_LITERALS = ["#N/A", "#REF!", "#NAME?", "#DIV/0!", "#VALUE!", "#NUM!", "#NULL!"];
const LITERAL_WORDS = ["N", "A", "REF", "NAME", "DIV", "VALUE", "NUM", "NULL"];
const ERROR_READERS = ["ISNA(#)", "ERROR.TYPE(#)", 'IFERROR(#,"caught")', "ISERROR(#)", "#"];

describe(`an error literal answers the same beside a bound name spelled as its letters (seed ${baseSeed})`, () => {
  it("over generated LET and LAMBDA bindings", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const calculation = pick(random, ERROR_READERS).replace("#", pick(random, ERROR_LITERALS));
      const word = pick(random, LITERAL_WORDS);
      const bound = random() < 0.5 ? `=LET(${word}, 7, ${calculation})` : `=LAMBDA(${word}, ${calculation})(7)`;
      assert.deepEqual(answer(bound, []), answer(`=${calculation}`, []), `seed ${baseSeed}: ${bound}`);
    });
  });
});
