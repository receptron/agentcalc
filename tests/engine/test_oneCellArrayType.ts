// TYPE of a one-element array is 64, as Excel answers it: the rule in oneCellTables.ts, Excel's
// recorded answers (tests/engine/fixtures/one-cell-array-type-excel.json), and generated formulas.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet, type SheetData } from "../../src/engine/index.ts";
import { answerKeepingOneCell, answersArray, keepsOneCellAnswer } from "../../src/engine/oneCellTables.ts";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const [TYPE_NUMBER, TYPE_TEXT, TYPE_LOGICAL, TYPE_ERROR, TYPE_OF_ARRAY] = [1, 2, 4, 16, 64];

describe("oneCellTables: when a one-cell answer stays a table", () => {
  it("knows the functions that always answer an array, in any case", () => {
    ["SEQUENCE", "regexextract", "Sort", "FILTER", "TRANSPOSE", "MMULT", "TEXTSPLIT", "MAP"].forEach((name) => assert.equal(answersArray(name), true, name));
  });

  it("leaves out functions that may answer a reference or one value, and unknown names", () => {
    ["INDEX", "XLOOKUP", "OFFSET", "INDIRECT", "TAKE", "DROP", "CHOOSEROWS", "ROW", "COLUMN", "IF", "LET", "SUM", "", "NOPE"].forEach((name) =>
      assert.equal(answersArray(name), false, name),
    );
  });

  it("keeps the one-cell table LET or a held value is handed, beside every array function's", () => {
    ["LET", "let.value", "SEQUENCE", "MAP"].forEach((name) => assert.equal(keepsOneCellAnswer(name), true, name));
    ["INDEX", "XLOOKUP", "TAKE", "IF", "LAMBDA", "SUM", ""].forEach((name) => assert.equal(keepsOneCellAnswer(name), false, name));
  });

  it("keeps the one-cell slice of an array constant, not of a reference or a calculation", () => {
    [
      ["TAKE", "{1;2}"],
      ["drop", " {1;2} "],
      ["CHOOSEROWS", "{1;2}"],
      ["CHOOSECOLS", '{"a",2}'],
      // A brace in text and brackets around the constant are still the constant.
      ["TAKE", '{1;"}"}'],
      ["TAKE", " ( ({1;2}) ) "],
    ].forEach(([name = "", source]) => assert.equal(keepsOneCellAnswer(name, [source ?? "", "1"]), true, name));
    [
      ["TAKE", "A1:A2"],
      ["TAKE", "SEQUENCE(2)"],
      ["TAKE", "{1;2}+0"],
      ["TAKE", "{1}+{2}"],
      ["TAKE", ""],
      ["TAKE", "{1;2"],
      ["TAKE", "({1;2},A1)"],
      ["TAKE", "{1,2;3,4}+{5,6;7,8}"],
      ["DROP", "{1;2,A1}"],
      ["CHOOSEROWS", "{1;2,}"],
      ["TAKE", "{1;{2}}"],
      ["INDEX", "{1;2}"],
      ["XLOOKUP", "{1}"],
    ].forEach(([name = "", source]) => assert.equal(keepsOneCellAnswer(name, [source ?? "", "1"]), false, `${name}(${source})`));
    assert.equal(keepsOneCellAnswer("TAKE"), false);
  });

  it("keeps a one-cell table only when asked to", () => {
    assert.deepEqual(answerKeepingOneCell([[1]], true), [[1]]);
    assert.equal(answerKeepingOneCell([[1]], false), 1);
    assert.equal(answerKeepingOneCell([[NA_ERROR]], true), NA_ERROR);
  });

  it("holds every other value as the calculator does, whether asked or not", () => {
    [true, false].forEach((keeps) => {
      assert.equal(answerKeepingOneCell(5, keeps), 5);
      assert.equal(answerKeepingOneCell("", keeps), "");
      assert.equal(answerKeepingOneCell([], keeps), VALUE_ERROR);
      assert.equal(answerKeepingOneCell([[]], keeps), VALUE_ERROR);
      assert.deepEqual(answerKeepingOneCell([[1, 2]], keeps), [[1, 2]]);
      assert.deepEqual(answerKeepingOneCell([[1, 2], [3]], keeps), [
        [1, 2],
        [3, NA_ERROR],
      ]);
    });
  });
});

describe("TYPE of a one-element array", () => {
  it("is 64 for an array a function, an expression or a lifted call answers", () => {
    [
      "=TYPE(SEQUENCE(1))",
      "=TYPE({1}+1)",
      "=TYPE(ABS({1}))",
      "=TYPE(SEQUENCE(1)*2)",
      "=TYPE(SORT({3}))",
      "=TYPE(IF({1},2,3))",
      '=TYPE(SEQUENCE(1)&"a")',
    ].forEach((formula) => assert.equal(formulaValue(formula), TYPE_OF_ARRAY, formula));
  });

  it("is the value's type for one value, a one-cell reference, and an answer that may be a reference", () => {
    const cases: [string, number][] = [
      ["=TYPE(1+1)", TYPE_NUMBER],
      ["=TYPE(B9:B9)", TYPE_NUMBER],
      ["=TYPE(B9:B9*2)", TYPE_NUMBER],
      ["=TYPE(SUM(SEQUENCE(1)))", TYPE_NUMBER],
      ["=TYPE(INDEX(SEQUENCE(3),1,1))", TYPE_NUMBER],
      ["=TYPE(XLOOKUP(1,{1},{2}))", TYPE_NUMBER],
      ['=TYPE(REGEXEXTRACT("abc","b",0))', TYPE_TEXT],
      ["=TYPE(FILTER({1;2},{0;0}))", TYPE_ERROR],
      ['=TYPE(FILTER({1},{0},"x"))', TYPE_TEXT],
      ["=TYPE(FILTER({1},{0},1))", TYPE_NUMBER],
      ["=TYPE(FILTER({1},{0},NA()))", TYPE_ERROR],
      ["=TYPE(SEQUENCE(0))", TYPE_ERROR],
      ["=TYPE(EXPAND(1/0,1))", TYPE_ERROR],
      ["=TYPE(MAP({1},LAMBDA(v,1/0)))", TYPE_ERROR],
    ];
    cases.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));
  });

  it("is 64 for a one-cell slice of an array constant, and the value's type for one of a reference", () => {
    [
      "=TYPE(TAKE({1;2},1))",
      "=TYPE(TAKE({1},1))",
      '=TYPE(TAKE({1;"}"},1))',
      "=TYPE(TAKE(({1;2}),1))",
      "=TYPE(DROP({1;2},1))",
      "=TYPE(CHOOSEROWS({1;2},2))",
      '=TYPE(CHOOSECOLS({"a",2},1))',
    ].forEach((formula) => assert.equal(formulaValue(formula), TYPE_OF_ARRAY, formula));
    assert.equal(formulaValue("=TYPE(TAKE(B9:B10,1))"), TYPE_NUMBER);
    assert.equal(formulaValue("=TYPE(TAKE({1,2;3,4}+{5,6;7,8},1,1))"), TYPE_NUMBER);
  });

  it("is 64 for a one-cell slice of a name holding an array, and the value's type where it holds a value", () => {
    ["=LET(v,{1;2},TYPE(TAKE(v,1)))", "=LET(v,{5},TYPE(CHOOSECOLS(v,1)))", "=TYPE(LAMBDA(v,TAKE(v,1))({7}))", "=LET(v,SEQUENCE(2),TYPE(DROP(v,1)))"].forEach(
      (formula) => assert.equal(formulaValue(formula), TYPE_OF_ARRAY, formula),
    );
    assert.equal(formulaValue("=LET(v,7,TYPE(TAKE(v,1)))"), TYPE_NUMBER);
    assert.equal(formulaValue("=LET(v,{#N/A;2},TYPE(TAKE(v,1)))"), TYPE_ERROR);
  });

  it("leaves the cell showing a one-cell answer its value", () => {
    assert.equal(formulaValue("=SEQUENCE(1)"), 1);
    assert.equal(formulaValue("={1}+1"), 2);
    assert.equal(formulaValue("=ROWS(SEQUENCE(1))"), 1);
    assert.equal(formulaValue("=ISNUMBER(SEQUENCE(1))"), true);
  });
});

describe("TYPE against Excel's recorded answers", () => {
  recordedCases("one-cell-array-type-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

type Written = string | number | boolean;

// Generated formulas over the operand kinds the rule tells apart.
const ATOMS = ["1", "-2", '"abc"', "TRUE", "A1", "A2", "A3", "A1:A1", "A1:A3", "{1}", "{1,2}", '{"x"}', "1/0", "NA()", "C9"];
const ARRAY_CALLS = (x: string): string[] => [
  "SEQUENCE(1)",
  "SEQUENCE(2)",
  `SEQUENCE(1,1,${x})`,
  'REGEXEXTRACT("abc","b",1)',
  'REGEXEXTRACT("abc","b",0)',
  `SORT(${x})`,
  `FILTER(${x},TRUE)`,
  `TRANSPOSE(${x})`,
  `TOCOL(${x})`,
  "MUNIT(1)",
  'TEXTSPLIT("a",",")',
];
const OTHER_CALLS = (x: string): string[] => [
  `INDEX(${x},1,1)`,
  `XLOOKUP(1,{1},${x})`,
  `TAKE(${x},1)`,
  `SUM(${x})`,
  `ABS(${x})`,
  `LEN(${x})`,
  `IF(${x},1,0)`,
  `LET(v,${x},v)`,
  `CHOOSE(1,${x})`,
];
const NON_ARRAY_HEADS = new Set(["INDEX", "XLOOKUP", "TAKE", "SUM", "CHOOSE"]);
const OPERATORS = ["+", "*", "&", "=", "-"];
const DEPTH = 3;
const COUNT = 400;
const SEED = 719;

function generated(random: Random, depth: number): string {
  if (depth === 0 || random() < 0.25) return pick(random, ATOMS);
  const roll = random();
  if (roll < 0.35) return pick(random, ARRAY_CALLS(generated(random, depth - 1)));
  if (roll < 0.7) return pick(random, OTHER_CALLS(generated(random, depth - 1)));
  return `${generated(random, depth - 1)}${pick(random, OPERATORS)}${generated(random, depth - 1)}`;
}

const row = (first: Written): { v: Written }[] => [{ v: first }, { v: "" }, { v: "" }, { v: "" }];

/** `=TYPE(X)` and `=X` side by side, with room for `=X` to spill: TYPE's answer and the cells X shows. */
function typeAndShown(expression: string): { type: CellValue; shown: CellValue[] } {
  const data = [row(5), row("t"), row(""), row(`=TYPE(${expression})`), row(`=${expression}`), row(""), row("")];
  const sheet: SheetData = { name: "S", data };
  const calculated = calculateSheet(sheet, [sheet], { skipFormatting: true }).data;
  const shown = [calculated[4]?.[0], calculated[4]?.[1], calculated[5]?.[0]].map((cell) => cell ?? "");
  return { type: calculated[3]?.[0] ?? "", shown };
}

/** The TYPE answers a shown value allows: a cell showing nothing holds a blank or empty text. */
const typesOfShown = (value: CellValue): number[] => {
  if (value === "") return [TYPE_NUMBER, TYPE_TEXT];
  if (isSpreadsheetErrorValue(value)) return [TYPE_ERROR];
  if (typeof value === "string") return [TYPE_TEXT];
  return [typeof value === "boolean" ? TYPE_LOGICAL : TYPE_NUMBER];
};

const wholeCallHead = (expression: string): string | null => {
  const head = /^([A-Z.]+)\(/.exec(expression)?.[1];
  return head !== undefined && expression.endsWith(")") && !/\)[^)]*\(/.test(expression.slice(head.length)) ? head : null;
};
// A slice of an array constant is an array, so TYPE answers 64 for it as for the constant.
const SLICED_CONSTANTS = new Set(ATOMS.filter((atom) => atom.startsWith("{")).map((constant) => `TAKE(${constant},1)`));
const hasArraySource = (expression: string): boolean =>
  expression.includes("{") || ARRAY_CALLS("").some((call) => expression.includes(call.slice(0, call.indexOf("(") + 1)));

describe("TYPE over generated formulas", () => {
  it(`agrees with the value shown unless the answer is an array (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: COUNT }, () => generated(random, DEPTH)).forEach((expression) => {
      const { type, shown } = typeAndShown(expression);
      const [first, right, below] = shown;
      const isOneCell = right === "" && below === "";
      if (type !== TYPE_OF_ARRAY) {
        assert.ok(typesOfShown(first ?? "").includes(Number(type)), `${expression}: TYPE ${String(type)}, shown ${JSON.stringify(first)}`);
        return;
      }
      if (!isOneCell) return;
      assert.ok(hasArraySource(expression), `64 with no array in ${expression}`);
      const mayAnswerReference = NON_ARRAY_HEADS.has(wholeCallHead(expression) ?? "") && !SLICED_CONSTANTS.has(expression);
      assert.ok(!mayAnswerReference, `64 from a call that may answer a reference: ${expression}`);
    });
  });
});

// A name stands for what it is bound to: TYPE of a calculation over a LET name or a LAMBDA parameter is
// TYPE of the same calculation with the bound text written in its place.
const BOUND = [
  "1",
  '"a"',
  "TRUE",
  "1/0",
  "{1}",
  "{-2}",
  "{1,2}",
  '{"a"}',
  "{TRUE}",
  "SEQUENCE(1)",
  "SEQUENCE(2)",
  "ABS({1})",
  "{1}+0",
  "A1",
  "A1:A1",
  "A1:A3",
  "SUM(A1:A3)",
  "INDEX(A1:A3,1)",
  "FILTER(A1:A3,A1:A3<>0)",
];
const READS = (v: string): string[] => [
  v,
  `ABS(${v})`,
  `${v}+1`,
  `ISNUMBER(${v})`,
  `LEN(${v})`,
  `IFERROR(${v},9)`,
  `${v}&"x"`,
  `N(${v})`,
  `SORT(${v})`,
  `INDEX(${v},1,1)`,
  `ROWS(${v})`,
];
const BINDINGS = [
  (x: string, read: string) => `LET(v,${x},${read})`,
  (x: string, read: string) => `LET(f,LAMBDA(v,${read}),f(${x}))`,
  (x: string, read: string) => `LET(u,${x},v,u,${read})`,
];
const BINDING_COUNT = 300;
const BINDING_SEED = Number(process.env["BOUND_TYPE_SEED"] ?? 905);

describe("TYPE through a LET name or a LAMBDA parameter", () => {
  it(`is TYPE with the bound text written in place (seed ${BINDING_SEED})`, () => {
    const random = seededRandom(BINDING_SEED);
    Array.from({ length: BINDING_COUNT }, () => pick(random, BOUND)).forEach((bound) => {
      const read = pick(random, READS("v"));
      const written = read.replaceAll("v", `(${bound})`);
      const through = pick(random, BINDINGS)(bound, read);
      assert.equal(typeAndShown(through).type, typeAndShown(written).type, `seed ${BINDING_SEED}: ${through} against ${written}`);
    });
  });
});
