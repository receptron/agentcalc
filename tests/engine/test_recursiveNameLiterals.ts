// A named LAMBDA that calls itself is written out one level per evaluation, into text already in the evaluator's form.
// Its definition, and every name the definition uses, is put in that form first, so each level reads the definition's
// quoted text as depth 0 does. Rerun the generated check with RECURSIVE_NAME_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, DefinedNameSpec } from "../../src/engine/types.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const NAMES: DefinedNameSpec[] = [
  { name: "Rdd", refersTo: '=LAMBDA(n,IF(n=0,"a""b",Rdd(n-1)))' },
  { name: "Ree", refersTo: '=LAMBDA(n,IF(n=0,"a\\b",Ree(n-1)))' },
  { name: "Raa", refersTo: '=LAMBDA(n,IF(n=0,"a\\",Raa(n-1)))' },
  // A name that is no LAMBDA, reached from inside the recursion.
  { name: "Txt", refersTo: '="a\\""b"' },
  { name: "Rt", refersTo: "=LAMBDA(n,IF(n=0,Txt,Rt(n-1)))" },
  // Another LAMBDA called from inside the recursion, quoting a bracket and a comma.
  { name: "Wrap", refersTo: '=LAMBDA(s,s&"\\"&",)")' },
  { name: "Rw", refersTo: '=LAMBDA(n,IF(n=0,Wrap("x"),Rw(n-1)))' },
  // Names after a quote written twice: the text must not end at it.
  { name: "Num", refersTo: "=123" },
  { name: "Rq", refersTo: '=LAMBDA(n,IF(n=0,"a""b"&Num,Rq(n-1)))' },
];

/** What `formula` answers in A1 of a sheet defining `names`. */
const answer = (formula: string, names: DefinedNameSpec[] = NAMES): CellValue => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]], names }]);
  return sheet?.data[0]?.[0] ?? null;
};

const DEPTHS = [0, 1, 2, 3];

describe("a recursive named LAMBDA reads its quoted text at every level (#232)", () => {
  const cases: [string, string][] = [
    ["Rdd", 'a"b'],
    ["Ree", "a\\b"],
    ["Raa", "a\\"],
    ["Rt", 'a\\"b'],
    ["Rw", "x\\,)"],
    ["Rq", 'a"b123'],
  ];
  cases.forEach(([name, expected]) => {
    DEPTHS.forEach((depth) => {
      it(`=${name}(${depth}) answers ${JSON.stringify(expected)}`, () => assert.equal(answer(`=${name}(${depth})`), expected));
    });
  });

  it('=Wrap("x"), the LAMBDA Rw calls, answers the same called directly', () => assert.equal(answer('=Wrap("x")'), "x\\,)"));

  it("reads INDIRECT's defined name, a LAMBDA that discards a quoted argument, as with any other argument", () => {
    ['"a\\"', '"a"', "1", '"a""b"'].forEach((argument) => {
      const names: DefinedNameSpec[] = [
        { name: "PickRef", refersTo: "=LAMBDA(x,y,y)" },
        { name: "Dest", refersTo: `=PickRef(${argument},B1)` },
      ];
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: '=INDIRECT("Dest")' }, { v: 7 }]], names }]);
      assert.equal(sheet?.data[0]?.[0], 7, argument);
    });
  });

  it("keeps a column range spelled as a name a column range, past a quote written twice", () => {
    const column: DefinedNameSpec[] = [
      { name: "B", refersTo: "=99" },
      { name: "Rb", refersTo: '=LAMBDA(n,IF(n=0,IF(FALSE,"a""b",ISREF(B:B)),Rb(n-1)))' },
    ];
    DEPTHS.forEach((depth) => assert.equal(answer(`=Rb(${depth})`, column), true, `depth ${depth}`));
  });

  it("leaves a sheet's own name and call inside quotes as text, past a quote written twice", () => {
    const own: DefinedNameSpec[] = [
      { name: "Foo", refersTo: "=42", scope: "sheet" },
      { name: "Rs", refersTo: '=LAMBDA(n,IF(n=0,"a"" S!Foo Rs(3) "&Foo,Rs(n-1)))', scope: "sheet" },
    ];
    DEPTHS.forEach((depth) => assert.equal(answer(`=Rs(${depth})`, own), 'a" S!Foo Rs(3) 42', `depth ${depth}`));
    assert.equal(answer('="a"" S!Foo "', own), 'a" S!Foo ', "a cell's own formula");
  });
});

// The pieces include the parameter's and the names' spellings, plain, qualified and called, which inside quotes are text.
const PIECES = ["a", "b", '"', "\\", "(", ")", ",", " ", "'", "n", "Rec", "Tail", "S!Tail", "Rec(1)"];
const TAIL = "!";
const SCOPES = ["workbook", "sheet"] as const;
const SEED = Number(process.env["RECURSIVE_NAME_SEED"] ?? Math.floor(Math.random() * 1_000_000));
const TRIALS = 200;
const MAX_LENGTH = 6;

/** Quoted text of up to `MAX_LENGTH` pieces, and its contents. */
function generatedText(random: Random): { written: string; contents: string } {
  const length = Math.floor(random() * (MAX_LENGTH + 1));
  const contents = Array.from({ length }, () => pick(random, PIECES)).join("");
  return { written: `"${contents.replaceAll('"', '""')}"`, contents };
}

describe(`a recursive named LAMBDA over generated quoted text (seed ${SEED}; rerun with RECURSIVE_NAME_SEED=${SEED})`, () => {
  it("answers the text's contents, the name used after it and a column range spelled as a name, at every depth", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { written, contents } = generatedText(random);
      const scope = pick(random, SCOPES);
      const names: DefinedNameSpec[] = [
        { name: "Tail", refersTo: `="${TAIL}"`, scope },
        { name: "B", refersTo: "=99", scope },
        { name: "Rec", refersTo: `=LAMBDA(n,IF(n=0,${written}&Tail&ISREF(B:B),Rec(n-1)))`, scope },
      ];
      const expected = `${contents}${TAIL}TRUE`;
      DEPTHS.forEach((depth) => assert.equal(answer(`=Rec(${depth})`, names), expected, `${scope} ${written} at depth ${depth}`));
    });
  });
});
