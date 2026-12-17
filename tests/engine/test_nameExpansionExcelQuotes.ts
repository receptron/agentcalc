// A defined name written into a cell's formula reads the formula's quoted text as Excel writes it: a quote written twice
// stands for one, and `\` is a character like any other, so `"a\"` ends where Excel ends it. Rerun the generated check
// with NAME_QUOTES_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const NAMES: DefinedNameSpec[] = [
  { name: "F", refersTo: '=LAMBDA(x,x&"!")' },
  { name: "G", refersTo: '="C:\\"' },
  { name: "K", refersTo: "=7" },
  { name: "Hh", refersTo: '=LAMBDA(s,s&"\\"&"(K)")' },
  { name: "Two", refersTo: "=LAMBDA(a,b,a&b)" },
  // Read by the evaluator's rule, the quoted ",s," would end early: its comma would split the body and its s be bound.
  { name: "Q", refersTo: '=LAMBDA(s,"\\"&",s,"&s)' },
  // A LAMBDA in brackets answered by a call: the brackets are taken off by the same rule, or LET cannot call it.
  { name: "Gr", refersTo: '=LAMBDA(x,(LAMBDA(y,y&"\\")))' },
  // Excel reads "\" as a parameter here, which is no name; the evaluator's rule would read one parameter and a text.
  { name: "Bad", refersTo: '=LAMBDA(a,"\\",a,"\\")' },
  // A call of the name being written in, inside a text the argument quotes; and one through a parameter bound to a LAMBDA.
  { name: "ApplyFn", refersTo: '=LAMBDA(g,g("a\\"&" g(5) "))' },
  // A definition that is no LAMBDA, using another name outside its quotes and naming it inside them.
  { name: "Outer", refersTo: '="a\\"&" K "&K' },
  // A LAMBDA in brackets bound as text and called with a LAMBDA: the call is deferred, its LAMBDAs unbracketed by the rule.
  { name: "Tb", refersTo: '=(LAMBDA(f,f("a\\"&" f(5) ")))' },
  // A LET inside the definition: the parameter written into its arguments, not into their quoted text.
  { name: "Nest", refersTo: '=LAMBDA(p,LET(q,"\\"&" p ",q&p))' },
  // As Gr, with a quoted ")" that the evaluator's rule would read as closing the inner LAMBDA.
  { name: "Grp", refersTo: '=LAMBDA(x,(LAMBDA(y,y&"\\"&")")))' },
];

/** What `formula` answers in A1 of a sheet defining `names`. */
const answer = (formula: string, names: DefinedNameSpec[] = NAMES): CellValue => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]], names }]);
  return sheet?.data[0]?.[0] ?? null;
};

const CASES: readonly [formula: string, expected: CellValue][] = [
  ['=F(1)&"a\\"&" F(5) "', "1!a\\ F(5) "],
  ['=F(1)&"a\\b\\"&" F(5) "', "1!a\\b\\ F(5) "],
  ['=F(1)&"a""b\\"&" F(5) "', '1!a"b\\ F(5) '],
  ['=F(1)&"\\"&"\\"&" F(5) "', "1!\\\\ F(5) "],
  ['=F(1)&LET(x,"a\\",x&" F(5) ")', "1!a\\ F(5) "],
  ['=Two("x\\","y")&" K "', "x\\y K "],
  ['=Hh("q")&K', "q\\(K)7"],
  ['=G&" F(5) "', "C:\\ F(5) "],
  ["=Q(7)", "\\,s,7"],
  ["=LET(z,Gr(1),z(1))", "1\\"],
  ["=Bad(1)", "#NAME?"],
  ['=F("a\\"&" F(5) ")', "a\\ F(5) !"],
  ["=ApplyFn(LAMBDA(x,x))", "a\\ g(5) "],
  ["=Outer", "a\\ K 7"],
  ['=Tb(LAMBDA(s,s&"\\"&" s "))', "a\\ f(5) \\ s "],
  ["=Nest(1)", "\\ p 1"],
  ['=Two(IF(TRUE,"a\\",0),7)', "a\\7"],
  ["=LET(z,Grp(1),z(1))", "1\\)"],
];

describe("defined names in a formula's quoted text", () => {
  CASES.forEach(([formula, expected]) => {
    it(`${formula} answers ${JSON.stringify(expected)}`, () => assert.equal(answer(formula), expected));
  });
  it("skips a sheet name in apostrophes by its own rule, a doubled apostrophe standing for one", () => {
    const formula = `=Two("a\\",'O''K, K'!A2)&" K "&K`;
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([
      { name: "S", data: [[{ v: formula }]], names: NAMES },
      { name: "O'K, K", data: [[{ v: 0 }], [{ v: 4 }]] },
    ]);
    assert.equal(sheet?.data[0]?.[0] ?? null, "a\\4 K 7");
  });
});

const PIECES = [
  '"a\\"',
  '"\\"',
  '"a""b"',
  '"\\b\\"',
  '" F(5) "',
  '"K"',
  "F(1)",
  "K",
  "G",
  'Hh("q")',
  'Two("x\\","y")',
  'LET(x,"a\\",x&K)',
  'LAMBDA(s,s&"\\")("z")',
  '"(,)"',
  "1",
  '""""',
  "Q(7)",
  "LET(z,Gr(1),z(1))",
  'F("a\\"&" F(5) ")',
  "ApplyFn(LAMBDA(x,x))",
  "Outer",
  'Tb(LAMBDA(s,s&"\\"&" s "))',
  "Nest(1)",
];
const MAX_PIECES = 5;
const TRIALS = 200;
const baseSeed = Number(process.env["NAME_QUOTES_SEED"] ?? Date.now() % 1_000_000);

const generatedFormula = (random: Random): string => `=${Array.from({ length: 1 + Math.floor(random() * MAX_PIECES) }, () => pick(random, PIECES)).join("&")}`;
const slashed = (value: CellValue): CellValue => (typeof value === "string" ? value.replaceAll("\\", "/") : value);
const SLASHED_NAMES = NAMES.map((spec) => ({ ...spec, refersTo: spec.refersTo.replaceAll("\\", "/") }));

describe(`a backslash is an ordinary character in a formula using names (NAME_QUOTES_SEED=${baseSeed})`, () => {
  it("writing every \\ as /, in the formula and the names, changes the answer only by the same swap", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const formula = generatedFormula(random);
      assert.deepEqual(slashed(answer(formula)), answer(formula.replaceAll("\\", "/"), SLASHED_NAMES), `${formula} (NAME_QUOTES_SEED=${baseSeed})`);
    });
  });
});
