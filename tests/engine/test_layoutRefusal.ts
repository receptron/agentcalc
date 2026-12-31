// A reference too large to lay out, read as one value or as an array value (a lift, an operator, a nested TRANSPOSE),
// answers the layout cap's #NUM! instead of #ERROR! or running without answering (#736, #850). A read bounded by the
// stored cells keeps its answer, and a table too large to lay out is refused after what one too large to spill is.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusesAreaRead, refusesTable } from "../../src/engine/layoutRefusal.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { TALL, onEmpty } from "./oversizedSheets.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// The engine's layout cap, as completeRows.ts states it: a table of more places than this is refused.
const CAP = 2 ** 27;
// Generous: FILTER's row-local path took seconds at the cap, BYROW a line at a time tens of seconds past it.
const QUICK_MS = 5000;
const NUM = "#NUM!";
const DENSE = { numericOnly: false };
const KINDS = [DENSE, { numericOnly: false, keepBlanks: true }, { numericOnly: true }, { numericOnly: false, skipBlanks: true }];

const area = (rows: number, columns: number) => ({ firstRow: 0, lastRow: rows - 1, firstCol: 0, lastCol: columns - 1 });

describe("refusesTable and refusesAreaRead", () => {
  it("refuse a table only past the cap, whatever its shape", () => {
    const shapes: [number, number, boolean][] = [
      [CAP, 1, false],
      [1, CAP, false],
      [CAP + 1, 1, true],
      [2 ** 14, 2 ** 13, false],
      [2 ** 14, 2 ** 13 + 1, true],
      [262_144, 16_384, true],
      [1, 1, false],
      [0, 0, false],
    ];
    assert.deepEqual(
      shapes.map(([rows, columns]) => refusesTable({ rows, columns })),
      shapes.map(([, , refused]) => refused),
    );
  });

  it("refuse a read keeping every place past the cap, never one keeping only stored cells", () => {
    assert.deepEqual(
      KINDS.map((kind) => refusesAreaRead(area(262_144, 16_384), kind)),
      [true, true, false, false],
    );
    assert.deepEqual(
      KINDS.map((kind) => refusesAreaRead(area(2 ** 14, 2 ** 13), kind)),
      [false, false, false, false],
    );
  });

  it("measure an area from its corners, an offset one included", () => {
    const offset = { firstRow: 5, lastRow: 5 + CAP, firstCol: 3, lastCol: 3 };
    assert.equal(refusesAreaRead(offset, DENSE), true);
    assert.equal(refusesAreaRead({ ...offset, lastRow: 4 + CAP }, DENSE), false);
  });
});

describe("a reference too large to lay out on an empty sheet", () => {
  it("answers #NUM! in a slot reading one value (#736)", () => {
    const formulas = ["=PROB({1;2},{0.5;0.5},@)", "=CORREL.TEST({1;2;3},{1;2;3},@)", "=ENTROPY({1;2;3},,@)", "=THEILSLOPES({1;2;3},{1;2;3},@)"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("answers #NUM! lifted element by element (#736)", () => {
    const formulas = [
      "=ROUND(1,@)",
      "=NORM.DIST(1,0,1,@)",
      "=LARGE({1;2;3},@)",
      "=FORECAST(@,{1;2;3},{1;2;3})",
      "=INTERP(@,{1;2;3},{1;2;3})",
      "=SPLINE(@,{1;2;3},{1;2;3})",
      "=KDE({1;2;3},@)",
    ];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("answers #NUM! as an array value: alone, under an operator, or through a nested TRANSPOSE (#850)", () => {
    const formulas = ["=@", "=@+1", "=-@", '=@&"x"', "=CUMPROD(1+@)", "=RLE(@>0)", "=ROWS(TRANSPOSE(@))", "=SUM(TRANSPOSE(@))", "=MMULT(TRANSPOSE(@),{1})"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
  });

  it("passes the refusal on as a value a catcher catches", () => {
    assert.equal(onEmpty("=IFERROR(ROUND(1,@),7)"), 7);
    assert.equal(onEmpty("=ISERROR(SUM(TRANSPOSE(@)))"), true);
  });

  it("keeps the answers read from the stored cells or the reference's shape", () => {
    const cases: [string, unknown][] = [
      ["=ROWS(@)", 262_144],
      ["=COLUMNS(@)", 16_384],
      ["=SUM(@)", 0],
      ["=COUNTA(@)", 0],
      ["=INDEX(@,1,1)", 0],
      ["=MMULT(@,{1})", "#VALUE!"],
      ["=TRANSPOSE(@)", "#SPILL!"],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
  });

  it("leaves a block that fits as before: #VALUE! in a one-value slot, a spilled table when lifted", () => {
    assert.equal(onEmpty("=PROB({1;2},{0.5;0.5},S!A1:B5)"), "#VALUE!");
    assert.equal(onEmpty("=ROWS(TRANSPOSE(S!A1:B5))"), 2);
    assert.equal(onEmpty("=ARRAYTOTEXT(ROUND(1,S!A1:B2))"), "1, 1, 1, 1");
  });
});

/** What `formula` answers in F!A1 beside `besideA1` in F!B1, `@` written as the huge reference over sheet S holding 0
 *  then 1, `~` as F!A1, and the draws it takes. */
function builtIn(formula: string, besideA1: number | null = null): { answer: unknown; draws: number } {
  const written = formula.replaceAll("@", "S!A1:XFD262144").replaceAll("~", "A1");
  const sheets: SheetData[] = [
    { name: "S", data: [[0, 1]] },
    { name: "F", data: [[{ v: written }, besideA1]] },
  ];
  return withScriptedDraws([0.5], () => new SpreadsheetEngine().calculateWorkbook(sheets)[1]?.data[0]?.[0]);
}

describe("a function building a table element by element over a reference too large to lay out (#736)", () => {
  it("answers #NUM! from MAP, REDUCE, SCAN and a whole INDEX selection, once its own checks pass", () => {
    const formulas = [
      "=MAP(@,LAMBDA(x,x+1))",
      "=MAP({1,2},@,LAMBDA(x,y,x+y))",
      "=REDUCE(0,@,LAMBDA(a,x,a+x))",
      "=SCAN(0,@,LAMBDA(a,x,a+x))",
      "=INDEX(@,0,0)",
      "=INDEX(@,0)",
    ];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
    assert.equal(onEmpty("=REDUCE(0,@,LAMBDA(a,a))"), "#VALUE!");
  });

  it("keeps a selection that fits and the small controls", () => {
    const cases: [string, unknown][] = [
      ["=INDEX(@,1,1)", 0],
      ["=ROWS(INDEX(@,0,0))", 262_144],
      ["=SUM(INDEX(@,0,0))", 0],
      ["=REDUCE(0,S!A1:B2,LAMBDA(a,x,a+x+1))", 4],
      ["=ARRAYTOTEXT(MAP(S!A1:B2,LAMBDA(x,x+1)))", "1, 1, 1, 1"],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
  });

  it("answers #SPILL! first where the table cannot spill from the cell, except REDUCE's one value", () => {
    const formulas = ["=MAP(@,LAMBDA(x,x))", "=SCAN(0,@,LAMBDA(a,x,a+x))", "=INDEX(@,0,0)", "=REDUCE(0,@,LAMBDA(a,x,a+x))"];
    assert.deepEqual(
      formulas.map((formula) => builtIn(formula, 1).answer),
      ["#SPILL!", "#SPILL!", "#SPILL!", NUM],
    );
    assert.deepEqual(
      formulas.map((formula) => builtIn(formula).answer),
      formulas.map(() => NUM),
    );
  });

  it("calls MAP's LAMBDA once at the first element before refusing, as a lift reads its first element", () => {
    assert.deepEqual(builtIn("=MAP(@,LAMBDA(x,~))"), { answer: "#REF!", draws: 0 });
    assert.deepEqual(builtIn("=MAP(@,LAMBDA(x,RAND()))"), { answer: NUM, draws: 1 });
    assert.deepEqual(builtIn("=SCAN(0,@,LAMBDA(a,x,RAND()))"), { answer: NUM, draws: 0 });
  });

  it("reads a range argument's stored cells: a missing sheet, a loop through the cell", () => {
    assert.equal(onEmpty("=REDUCE(0,Nope!A1:XFD262144,LAMBDA(a,x,a+x))"), "#REF!");
    const loops = ["=MAP(A1:XFD262144,LAMBDA(x,x))", "=REDUCE(0,A1:XFD262144,LAMBDA(a,x,a))", "=INDEX(A1:XFD262144,0,0)"];
    assert.deepEqual(
      loops.map((formula) => new SpreadsheetEngine().calculateWorkbook([{ name: "F", data: [[{ v: formula }]] }])[0]?.data[0]?.[0]),
      loops.map(() => "#REF!"),
    );
  });
});

describe("BYROW and BYCOL over a reference too large to lay out (#937)", () => {
  it("answers #NUM! from BYROW and BYCOL past the cap, at once, and their lines below it (#937)", () => {
    const started = Date.now();
    const formulas = ["=BYROW(@,LAMBDA(r,SUM(r)))", "=ROWS(BYROW(@,LAMBDA(r,SUM(r))))", "=BYCOL(@,LAMBDA(c,SUM(c)))", "=ROWS(BYROW(S!A1:XFD8193,LAMBDA(r,1)))"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
    assert.ok(Date.now() - started < QUICK_MS, "refused without calling the LAMBDA per line");
    assert.equal(onEmpty("=ROWS(BYROW(S!A1:XFD100,LAMBDA(r,SUM(r))))"), 100);
    assert.equal(onEmpty("=IFERROR(BYCOL(@,LAMBDA(c,1)),7)"), 7);
  });

  it("calls BYROW's and BYCOL's LAMBDA once at the first line before refusing, as MAP's at its first element", () => {
    assert.deepEqual(builtIn("=BYROW(@,LAMBDA(r,~))"), { answer: "#REF!", draws: 0 });
    // B1 holds a value: BYROW and BYCOL ask for no spill room, so the refusal is #NUM!, not MAP's #SPILL!.
    assert.deepEqual(builtIn("=BYROW(@,LAMBDA(r,RAND()))", 1), { answer: NUM, draws: 1 });
    assert.deepEqual(builtIn("=BYCOL(@,LAMBDA(c,RAND()))", 1), { answer: NUM, draws: 1 });
    // The LAMBDA draws only when handed exactly the first line, whole and as a reference: S holds 0 then 1 in its first row.
    const firstRow = "AND(ISREF(r),ROWS(r)=1,COLUMNS(r)=16384,COUNT(r)=2,SUM(r)=1,INDEX(r,1,2)=1)";
    const firstColumn = "AND(ISREF(c),ROWS(c)=262144,COLUMNS(c)=1,COUNT(c)=1,SUM(c)=0,ISNUMBER(INDEX(c,1,1)))";
    assert.deepEqual(builtIn(`=BYROW(@,LAMBDA(r,IF(${firstRow},RAND(),0)))`), { answer: NUM, draws: 1 });
    assert.deepEqual(builtIn(`=BYCOL(@,LAMBDA(c,IF(${firstColumn},RAND(),0)))`), { answer: NUM, draws: 1 });
    assert.equal(onEmpty("=BYROW(Nope!A1:XFD262144,LAMBDA(r,1))"), "#REF!");
  });

  it("finds a loop through a cell in neither first line, as the stored cells are read before refusing", () => {
    const formulas = ["=BYROW(A1:XFD262144,LAMBDA(r,1))", "=BYCOL(A1:XFD262144,LAMBDA(c,1))"];
    const inB2 = (formula: string): unknown =>
      new SpreadsheetEngine().calculateWorkbook([{ name: "F", data: [[null], [null, { v: formula }]] }])[0]?.data[1]?.[1];
    assert.deepEqual(
      formulas.map(inB2),
      formulas.map(() => "#REF!"),
    );
  });
});

// `@` drawn: a calculated argument answering the huge reference, which the evaluator hands a helper as written.
const DRAWN_HUGE = "OFFSET(S!A1,0*RAND(),0,262144,16384)";

/** What `formula` answers in F!A1, sheet S holding in A1 a formula refused for its size, sheet F first or last, and its draws. */
function besideRefusedCell(formula: string, cellFirst: boolean): { answer: unknown; draws: number } {
  const stored: SheetData[] = [
    { name: "S", data: [[{ v: "=SUM(T!A1:XFD262144+1)" }]] },
    { name: "T", data: [[1]] },
  ];
  const sheets = cellFirst ? [...stored, { name: "F", data: [[{ v: formula }]] }] : [{ name: "F", data: [[{ v: formula }]] }, ...stored];
  return withScriptedDraws([0.5], () => new SpreadsheetEngine().calculateWorkbook(sheets).find((sheet) => sheet.name === "F")?.data[0]?.[0]);
}

describe("a LAMBDA helper's array argument whose value is refused for its size (#645)", () => {
  it("answers the refusal, not the LAMBDA over one #NUM! element", () => {
    const formulas = [
      `=BYROW(${DRAWN_HUGE},LAMBDA(x,7))`,
      "=BYCOL(INDEX(@,0*RAND(),0),LAMBDA(x,7))",
      `=MAP(${DRAWN_HUGE},LAMBDA(x,7))`,
      `=MAP(${DRAWN_HUGE},LAMBDA(x,ERROR.TYPE(x)))`,
      '=BYROW(INDIRECT(IF(RAND()>=0,"S!A1:XFD262144","S!A1")),LAMBDA(x,7))',
      '=MAP(INDIRECT(IF(RAND()>=0,"S!A1:XFD262144","S!A1")),LAMBDA(x,7))',
      `=SCAN(0,${DRAWN_HUGE},LAMBDA(a,x,7))`,
      `=REDUCE(0,${DRAWN_HUGE},LAMBDA(a,x,7))`,
      `=MAP({1},${DRAWN_HUGE},LAMBDA(x,y,7))`,
      "=BYROW(LET(r,RAND(),OFFSET(S!A1,0*r,0,262144,16384)),LAMBDA(x,7))",
      "=BYROW(@+1,LAMBDA(x,7))",
      "=MAP(ABS(@),LAMBDA(x,7))",
      "=BYCOL(TRANSPOSE(@),LAMBDA(x,7))",
    ];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => NUM),
    );
    assert.equal(onEmpty(`=IFERROR(MAP(${DRAWN_HUGE},LAMBDA(x,7)),"c")`), "c");
  });

  it("hands the LAMBDA a #NUM! the argument calculates, and a small drawn reference's elements, as before", () => {
    const cases: [string, unknown][] = [
      ["=MAP(SQRT(-1),LAMBDA(x,7))", 7],
      ["=BYROW(1/0,LAMBDA(x,ERROR.TYPE(x)))", 2],
      ["=REDUCE(0,SQRT(-1),LAMBDA(a,x,7))", 7],
      ["=ROWS(MAP(OFFSET(S!A1,0*RAND(),0,3,2),LAMBDA(x,7)))", 3],
      ["=REDUCE(0,OFFSET(S!A1,0*RAND(),0,3,2),LAMBDA(a,x,a+1))", 6],
      // A refusal the argument catches is gone: its fallback is handed on, one value, an error or a table.
      ["=MAP(IFERROR(ROUND(1,@),9),LAMBDA(x,x))", 9],
      ["=MAP(IFERROR(ROUND(1,@),1/0),LAMBDA(x,ERROR.TYPE(x)))", 2],
      ["=ROWS(MAP(IFERROR(ROUND(1,@),{1;2;3}),LAMBDA(x,x)))", 3],
      ["=ROWS(MAP(IFERROR(ROUND(1,@),{#NUM!;1}),LAMBDA(x,7)))", 2],
      ["=COLUMNS(MAP(IFERROR(ROUND(1,@),{#NUM!,1}),LAMBDA(x,7)))", 2],
      // A function answering #NUM! for the size of its own answer answers an error value, as OLS(@) does.
      ["=MAP(CORRMATRIX(@),LAMBDA(x,7))", 7],
    ];
    assert.deepEqual(
      cases.map(([formula]) => onEmpty(formula)),
      cases.map(([, answer]) => answer),
    );
  });

  it("leaves a referenced cell's own refusal to that cell, calculated before or while the helper reads it", () => {
    const formulas = ["=MAP(OFFSET(S!A1,0*RAND(),0,1,1),LAMBDA(x,7))", "=MAP(S!A1+0,LAMBDA(x,7))"];
    [true, false].forEach((cellFirst) =>
      assert.deepEqual(
        formulas.map((formula) => besideRefusedCell(formula, cellFirst).answer),
        formulas.map(() => 7),
      ),
    );
  });

  it("calls the LAMBDA as before the refusal, so its draws and a loop through the cell stay", () => {
    assert.deepEqual(builtIn(`=MAP(${DRAWN_HUGE},LAMBDA(x,RAND()))`), { answer: NUM, draws: 2 });
    assert.deepEqual(builtIn(`=REDUCE(0,${DRAWN_HUGE},LAMBDA(a,x,RAND()))`), { answer: NUM, draws: 2 });
    assert.deepEqual(builtIn(`=SCAN(0,${DRAWN_HUGE},LAMBDA(a,x,RAND()))`), { answer: NUM, draws: 2 });
    assert.deepEqual(builtIn(`=MAP(${DRAWN_HUGE},{1,2},LAMBDA(x,y,RAND()))`), { answer: NUM, draws: 3 });
    // The loop is met before the answer; the draws are main's, the argument read again on the way to the loop.
    assert.deepEqual(builtIn(`=BYROW(${DRAWN_HUGE},LAMBDA(r,~))`), { answer: "#REF!", draws: 3 });
  });
});

// A table too large to lay out is refused after the reads a table too large to spill is refused after: each formula
// with `@` as a reference the formula's cell has room for, and `~` as that cell, answers and draws as the same formula
// does where `@` cannot spill, with that refusal's #SPILL! as #NUM!. Sheet S holds 0 then 1, so one element is taken.
// `Nope@` names a sheet the workbook lacks.
const LIFTED = [
  "=@+~",
  "=ROUND(@,~)",
  "=ROUND(@,Nope!A1)",
  "=ROUND(1,Nope@)",
  "=IF(@,~,0)",
  "=IF(@,A1:B3,0)",
  "=IF(@,Nope!A1:B2,0)",
  "=ROUND(@,RAND())",
  "=IF(@,RAND(),0)",
  "=@*RAND()",
];
// What the spill refusal answers and draws for each of LIFTED, as on main before the layout refusal existed: the first
// element read once, a loop through the cell found there or in a range read, any other failure left to its element.
const [LOOP, SPILL] = ["#REF!", "#SPILL!"];
const SPILL_REFUSALS = [LOOP, LOOP, SPILL, SPILL, SPILL, LOOP, SPILL, SPILL, SPILL, SPILL].map((answer, at) => ({
  answer,
  draws: at === LIFTED.indexOf("=ROUND(@,RAND())") || at === LIFTED.indexOf("=@*RAND()") ? 1 : 0,
}));
const STORED: SheetData = { name: "S", data: [[0, 1]] };

/** What `formula` answers in row `row` of sheet F, `@` written as `reference` and `~` as its own cell, and its draws. */
function refusedIn(formula: string, row: number, reference: string): { answer: unknown; draws: number } {
  const written = formula.replaceAll("@", reference).replaceAll("~", `A${row + 1}`);
  const data = Array.from({ length: row + 1 }, (_, at) => (at === row ? [{ v: written }] : [null]));
  return withScriptedDraws([0.5], () => new SpreadsheetEngine().calculateWorkbook([STORED, { name: "F", data }])[1]?.data[row]?.[0]);
}

describe("what comes before the layout refusal", () => {
  it("a lifted table is refused after the reads the spill refusal makes", () => {
    const refused = LIFTED.map((formula) => refusedIn(formula, 0, "S!A1:XFD262144"));
    const spilled = LIFTED.map((formula) => refusedIn(formula, 1, "S!A1:XFD1048576"));
    assert.deepEqual(
      refused,
      spilled.map(({ answer, draws }) => ({ answer: answer === "#SPILL!" ? NUM : answer, draws })),
    );
    assert.deepEqual(spilled, SPILL_REFUSALS);
  });

  it("a sheet the workbook lacks answers #REF! when read whole or as the formula's own operand", () => {
    const formulas = ["=Nope!A1:XFD262144", "=Nope!A1:XFD262144+1", "=PROB({1;2},{0.5;0.5},Nope!A1:XFD262144)"];
    assert.deepEqual(
      formulas.map(onEmpty),
      formulas.map(() => "#REF!"),
    );
  });

  it("a loop through the formula's own cell is still found", () => {
    const formulas = [
      "=ROUND(1,A1:XFD262144)",
      "=A1:XFD262144+1",
      "=PROB({1;2},{0.5;0.5},A1:XFD262144)",
      "=ROWS(TRANSPOSE(A1:XFD262144))",
      "=MAP(A1:XFD262144,LAMBDA(x,x))",
      "=REDUCE(0,A1:XFD262144,LAMBDA(a,x,a))",
    ];
    const answers = formulas.map((formula) => new SpreadsheetEngine().calculateWorkbook([{ name: "F", data: [[{ v: formula }]] }])[0]?.data[0]?.[0]);
    assert.deepEqual(
      answers,
      formulas.map(() => "#REF!"),
    );
  });

  it("a table that cannot spill from its cell answers #SPILL!", () => {
    const empty: SheetData = { name: "S", data: [] };
    const [, alone, lifted] = valuesOn([empty], ["", "=S!A1:XFD1048576", "=S!A1:XFD1048576+1"]);
    assert.deepEqual([alone, lifted], ["#SPILL!", "#SPILL!"]);
  });
});

// FILTER over S!A1:XFD262144 (S empty) and a mask in sheet M read row by row past the sheet: the kept rows are refused
// when too large to lay out, and only they are copied (#935).
const ROW_LOCAL_FILTER = "FILTER(S!A1:XFD262144,M!A1:A262144)";

/** What `formula` answers in F!A1 (or F!B1 when `offset`) beside a mask `mask` in M's column A, and how long it took. */
function filteredBy(mask: (number | null)[], formula: string, offset = false): { answer: unknown; quick: boolean } {
  const sheets: SheetData[] = [
    { name: "S", data: [] },
    { name: "M", data: mask.map((flag) => [flag]) },
    { name: "F", data: [offset ? [null, { v: formula }] : [{ v: formula }]] },
  ];
  const started = Date.now();
  const answer = new SpreadsheetEngine().calculateWorkbook(sheets)[2]?.data[0]?.[offset ? 1 : 0];
  return { answer, quick: Date.now() - started < QUICK_MS };
}

const onesMask = (count: number): number[] => Array.from({ length: count }, () => 1);

describe("FILTER's row-local path keeping rows too large to lay out (#935)", () => {
  it("answers #NUM! nested, or whole where the cell has room, past the cap, and the rows kept below it", () => {
    assert.deepEqual(filteredBy(onesMask(TALL), `=ROWS(${ROW_LOCAL_FILTER})`), { answer: NUM, quick: true });
    assert.deepEqual(filteredBy(onesMask(TALL), `=${ROW_LOCAL_FILTER}`), { answer: NUM, quick: true });
    assert.deepEqual(filteredBy(onesMask(12), `=ROWS(${ROW_LOCAL_FILTER})`), { answer: 12, quick: true });
  });
  it("answers #SPILL! first where the cell cannot spill it", () => {
    assert.deepEqual(filteredBy(onesMask(TALL), `=${ROW_LOCAL_FILTER}`, true), { answer: "#SPILL!", quick: true });
  });
  it("keeps one row for a mask keeping one, however far below its stored cells reach", () => {
    const mask: (number | null)[] = [1, ...Array.from({ length: 99_998 }, () => null), 0];
    assert.deepEqual(filteredBy(mask, `=ROWS(${ROW_LOCAL_FILTER})`), { answer: 1, quick: true });
  });
});
