// A choosing call whose deciding argument is an error answers that error as a value to the function
// around it (#535), whether its branches name cells or hold values: `ISERROR(IF(A1>0,B1,C1))` is TRUE
// when A1 is #N/A. The generated check: with the deciding argument an error, a function that reads
// errors answers alike for reference branches and value branches. Rerun with UNDECIDED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { explainCells } from "../../src/core/explainCells.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const ROW_ONE = ["=NA()", 2, 3, "=1/0"];
const FORMULA_COLUMN = 4;
const CASES = 300;

/** What `formula`, written in E1 beside A1 `=NA()`, B1 2, C1 3 and D1 `=1/0`, comes to. */
function valueOf(formula: string): CellValue | undefined {
  const data = [[...ROW_ONE, formula].map((v) => ({ v }))];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[0]?.[FORMULA_COLUMN];
}

describe("a choosing call decided by an error", () => {
  it("is that error to a function that reads errors", () => {
    assert.equal(valueOf("=ISERROR(IF(A1>0,B1,C1))"), true);
    assert.equal(valueOf("=ISNA(IFS(A1>0,B1))"), true);
    assert.equal(valueOf("=ERROR.TYPE(IF(A1>0,B1,C1))"), 7);
    assert.equal(valueOf("=TYPE(IF(A1>0,B1,C1))"), 16);
    assert.equal(valueOf("=ISERROR(IF(1/0,B1,C1))"), true);
    assert.equal(valueOf("=ISERROR(CHOOSE(D1,B1,C1))"), true);
    assert.equal(valueOf('=IFERROR(IF(A1>0,B1,C1),"c")'), "c");
  });

  it("is no reference to ISREF, and its error to ROW", () => {
    assert.equal(valueOf("=ISREF(IF(A1>0,B1,C1))"), false);
    assert.equal(valueOf("=ROW(IF(A1>0,B1,C1))"), "#N/A");
  });

  it("is that error when a LET binds it", () => {
    assert.equal(valueOf("=LET(x,IF(A1>0,B1,C1),ISERROR(x))"), true);
    assert.equal(valueOf("=ISREF(LET(x,IF(A1>0,B1,C1),x))"), false);
  });

  it("leaves a decided call reading its reference", () => {
    assert.equal(valueOf("=ISREF(IF(TRUE,B1))"), true);
    assert.equal(valueOf("=ROW(IF(TRUE,B1))"), 1);
    assert.equal(valueOf("=COUNTIF(IF(TRUE,B1),2)"), 1);
  });
});

describe("explain", () => {
  it("shows the parts of a formula a choosing call decided by an error is part of", () => {
    const data = [[...ROW_ONE, "=ROW()+IF(A1>0,B1,C1)"].map((v) => ({ v }))];
    const [explained] = explainCells([{ name: "S", data }], ["E1"]);
    assert.match(explained ?? "", /Its parts: ROW\(\) = 1; IF\(A1>0,B1,C1\) = #N\/A\./);
  });
});

const baseSeed = Number(process.env["UNDECIDED_SEED"] ?? Date.now() % 1_000_000);
const DECIDERS = ["A1>0", "A1", "D1", "1/0", "NA()", "D1=1"];
const OUTER = ["ISERROR(#)", "ISNA(#)", "ISERR(#)", "ERROR.TYPE(#)", "TYPE(#)", "ISREF(#)", 'IFERROR(#,"c")', "LET(x,#,ISERROR(x))"];
const CHOICES: ((decider: string, first: string, second: string) => string)[] = [
  (decider, first, second) => `IF(${decider},${first},${second})`,
  (decider, first) => `IFS(${decider},${first})`,
  (decider, first, second) => `CHOOSE(${decider},${first},${second})`,
  (decider, first, second) => `SWITCH(${decider},1,${first},${second})`,
];
const REFERENCE_BRANCHES: [string, string][] = [
  ["B1", "C1"],
  ["B1:C1", "C1"],
  ["(B1)", "INDEX(B1:C1,2)"],
];

describe(`reference branches answer as value branches (seed ${baseSeed})`, () => {
  it("for generated calls", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const outer = pick(random, OUTER);
      const choice = pick(random, CHOICES);
      const decider = pick(random, DECIDERS);
      const [first, second] = pick(random, REFERENCE_BRANCHES);
      const withReferences = `=${outer.replace("#", choice(decider, first, second))}`;
      const withValues = `=${outer.replace("#", choice(decider, "2", "3"))}`;
      assert.deepEqual(valueOf(withReferences), valueOf(withValues), `seed ${baseSeed}: ${withReferences}`);
    });
  });
});
