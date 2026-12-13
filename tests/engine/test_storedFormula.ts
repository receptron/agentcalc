// The formula as Excel stores it, which FORMULATEXT answers: the rules one by one, text it must leave
// alone, and generated formulas whose every change is one of the rules.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { formulaTokens, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { storedFormula } from "../../src/engine/storedFormula.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { typedFormula } from "./storedFormulaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const workbook = { isKnownFunction: (name: string): boolean => functionRegistry.hasFunction(name), sheetNames: ["Sheet1", "Sheet2", "My Sheet"] };
const stored = (formula: string): string => storedFormula(formula, workbook);

describe("storedFormula: the rules", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["=sum(1,2)", "=SUM(1,2)"],
    ["=Sum(1,2)", "=SUM(1,2)"],
    ["=t.dist(1,2,TRUE)", "=T.DIST(1,2,TRUE)"],
    ["=false()", "=FALSE()"],
    ["=sum(a2,$c$2:d3)", "=SUM(A2,$C$2:D3)"],
    ["=sum(c:c)", "=SUM(C:C)"],
    ["=sum(3:3)", "=SUM(3:3)"],
    ["=a$2+$a3", "=A$2+$A3"],
    ["=IFERROR(a2:c3 b2:d4,0)", "=IFERROR(A2:C3 B2:D4,0)"],
    ["=sheet2!a1", "=Sheet2!A1"],
    ["=sum(SHEET1:sheet2!a2)", "=SUM(Sheet1:Sheet2!A2)"],
    ["=sHEET1:'My Sheet'!a1", "=Sheet1:'My Sheet'!A1"],
    ["='my sheet':sheet2!a1", "='my sheet':Sheet2!A1"],
    ["=iserror(#div/0!)", "=ISERROR(#DIV/0!)"],
    ["=true", "=TRUE"],
    ["=IFERROR(FOO(1)+fOo(2),0)", "=IFERROR(FOO(1)+FOO(2),0)"],
    ["=let(x,1,X+1)", "=LET(x,1,x+1)"],
    ["=lambda(Ab,aB+1)(2)", "=LAMBDA(Ab,Ab+1)(2)"],
    ["=1e3+1E+3", "=1000+1000"],
    ["=.5", "=0.5"],
    ["=1.0+1.50", "=1+1.5"],
    ["=0.1e-1", "=0.01"],
    ["=+1", "=1"],
    ["=sum( 1 , 2 )", "=SUM( 1, 2 )"],
    ["=sum(1,\n2)", "=SUM(1,\n2)"],
  ];
  cases.forEach(([typed, expected]) => {
    it(`${JSON.stringify(typed)} is stored as ${JSON.stringify(expected)}`, () => assert.equal(stored(typed), expected));
  });
});

describe("storedFormula: what it leaves as typed", () => {
  const cases: readonly string[] = [
    "",
    "=",
    "plain text",
    "=IFERROR(foo(1),0)",
    "= 1+1",
    "=1  +  2",
    "=-  1",
    "=(1)",
    "=1-+1",
    '="abc"&"Def"&INDIRECT("a2")',
    "='my sheet'!A1",
    "=nosheet!A1",
    "=_xlfn.xlookup(1,{1},{2})",
    "=1e20",
    "=1e-9",
    "=1e309",
    "=1e3E+3",
    "=1.5.5",
    '="unterminated , x',
    "=SUM(1\n,2)",
  ];
  cases.forEach((typed) => {
    it(`${JSON.stringify(typed)} is stored as typed`, () => assert.equal(stored(typed), typed));
  });
});

const tokensOf = (formula: string): FormulaToken[] => formulaTokens(formula.slice(1), SPREADSHEET_ERRORS);
const sameIgnoringCase = (left: string, right: string): boolean => left.toUpperCase() === right.toUpperCase();

/** Whether a token of the typed formula became `after` by one of the rules. */
function isExplained(before: FormulaToken, after: FormulaToken | undefined): boolean {
  if (after === undefined || before.kind !== after.kind) return false;
  if (before.text === after.text) return true;
  if (before.kind === "word" || before.kind === "error") return sameIgnoringCase(before.text, after.text);
  return before.kind === "number" && Number(before.text) === Number(after.text) && !/e/i.test(after.text);
}

const NOT_EXPLAINED = -1;

/** Whether the token at `index` of the typed formula is one the rules drop: a leading `+`, a space before a `,`. */
const isDropped = (before: readonly FormulaToken[], index: number): boolean =>
  (index === 0 && before[0]?.text === "+") || (before[index]?.text === " " && before.slice(index).find((next) => next.text !== " ")?.text === ",");

/** Whether every token of `typed` either survives explained into `result` or is one the rules drop. */
function everyChangeExplained(typed: string, result: string): boolean {
  const before = tokensOf(typed);
  const after = tokensOf(result);
  const matched = before.reduce((at, token, index) => {
    if (at === NOT_EXPLAINED) return at;
    if (isExplained(token, after[at])) return at + 1;
    return isDropped(before, index) ? at : NOT_EXPLAINED;
  }, 0);
  return matched === after.length;
}

const GENERATED_FORMULAS = 2000;
const EVALUATED_FORMULAS = 300;
const SEED = 19680;

const valueOf = (formula: string): unknown => {
  const sheet1 = [[{ v: formula }], [{ v: 2 }, { v: 3 }], [{ v: 4 }, { v: 5 }]];
  const sheet2 = [[{ v: 7 }, { v: 8 }]];
  const mySheet = [[{ v: 9 }]];
  const calculated = new SpreadsheetEngine().calculateWorkbook([
    { name: "Sheet1", data: sheet1 },
    { name: "Sheet2", data: sheet2 },
    { name: "My Sheet", data: mySheet },
  ]);
  return calculated[0]?.data[0]?.[0];
};

describe(`storedFormula over generated formulas (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const formulas = Array.from({ length: GENERATED_FORMULAS }, () => typedFormula(random));

  it("changes a formula only by the rules, and leaves string literals and quoted sheet names alone", () => {
    const unexplained = formulas.filter((typed) => !everyChangeExplained(typed, stored(typed)));
    assert.deepEqual(unexplained.slice(0, 5), []);
    assert.ok(
      formulas.some((typed) => stored(typed) !== typed),
      "the generator reaches the rules",
    );
  });

  it("is stored the same when stored again", () => {
    formulas.forEach((typed) => assert.equal(stored(stored(typed)), stored(typed), typed));
  });

  it("calculates to the same answer as the formula typed", () => {
    formulas.slice(0, EVALUATED_FORMULAS).forEach((typed) => assert.deepEqual(valueOf(stored(typed)), valueOf(typed), typed));
  });
});
