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
    ["Wrap", "x\\,)"],
    ["Rw", "x\\,)"],
  ];
  cases.forEach(([name, expected]) => {
    DEPTHS.forEach((depth) => {
      it(`=${name}(${depth}) answers ${JSON.stringify(expected)}`, () => {
        const call = name === "Wrap" ? '=Wrap("x")' : `=${name}(${depth})`;
        assert.equal(answer(call), expected);
      });
    });
  });
});

// The pieces include the parameter's and the name's spellings, which inside quotes are text.
const PIECES = ["a", "b", '"', "\\", "(", ")", ",", " ", "'", "n", "Rec"];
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
  it("answers the text's contents at every depth", () => {
    forTrials(SEED, TRIALS, (random) => {
      const { written, contents } = generatedText(random);
      const names: DefinedNameSpec[] = [{ name: "Rec", refersTo: `=LAMBDA(n,IF(n=0,${written},Rec(n-1)))` }];
      DEPTHS.forEach((depth) => assert.equal(answer(`=Rec(${depth})`, names), contents, `${written} at depth ${depth}`));
    });
  });
});
