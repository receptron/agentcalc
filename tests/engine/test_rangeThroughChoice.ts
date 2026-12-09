// A reference IF, CHOOSE, IFS, SWITCH or LET answers is read as that reference (#500), by a function
// given it and by an operator beside it: `COUNTIF(IF(TRUE,A1),">0")` reads A1 as `COUNTIF(A1,">0")`.
// The generated check: a registered function with one reference argument wrapped in a choosing call
// answers as with the reference written. Rerun with RANGE_CHOICE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const COLUMN_A: (string | number)[] = [3, "x", "", "=1/0", "TRUE"];
const FORMULA_COLUMN = 2;

/** What `formula`, written in C1 beside column A and B (10, 11, …), shows down column C. */
function spilled(formula: string): CellValue[] {
  const data = COLUMN_A.map((a, row) => [{ v: a }, { v: 10 + row }, { v: row === 0 ? formula : "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return COLUMN_A.map((_, row) => sheet?.data[row]?.[FORMULA_COLUMN] ?? "");
}
const first = (formula: string): CellValue | undefined => spilled(formula)[0];

describe("the issue's formulas", () => {
  it("count, match and index the reference a choosing call answers", () => {
    assert.equal(first("=COUNTA(IF(TRUE,A2:B3))"), 3);
    assert.equal(first("=COUNTA(CHOOSE(1,A2:B3))"), 3);
    assert.equal(first("=COUNTBLANK(IF(TRUE,A1:A3))"), 1);
    assert.equal(first('=COUNTIF(IF(TRUE,A1),">0")'), 1);
    assert.equal(first('=SUMIF(SWITCH(1,1,A1),">0")'), 3);
    assert.equal(first("=MATCH(3,IF(TRUE,A1),0)"), 1);
    assert.equal(first("=INDEX(IF(TRUE,A1),1)"), 3);
    assert.equal(first("=COUNTA(IFS(TRUE,A1:A3))"), 2);
    assert.equal(first("=XLOOKUP(3,IF(TRUE,A1),B1)"), 10);
  });

  it("read an empty cell of a chosen range as empty, in a function and beside an operator", () => {
    assert.deepEqual(spilled("=UPPER(IF(TRUE,A1:A3))").slice(0, 3), ["3", "X", ""]);
    assert.deepEqual(spilled('=CHOOSE(1,A1:A3)&"!"').slice(0, 3), ["3!", "x!", "!"]);
  });
});

describe("what stays as it was", () => {
  it("a call that is the whole formula, a value chosen, and a call holding a draw", () => {
    assert.equal(first("=IF(TRUE,A3)"), 0);
    assert.equal(first("=COUNTA(IF(FALSE,A1:A3,5))"), 1);
    assert.equal(first('=COUNTIF(IF(RAND()<2,A1:A2,0),">0")'), 1);
  });

  it("a choosing call that fails its own checks answers its error, never the reference", () => {
    assert.equal(first("=COUNTA(IF(TRUE,A1:A3,2,3))"), "#ERROR!");
    assert.equal(first('=COUNTIF(IF(TRUE,A1:A2,2,3),">0")'), "#ERROR!");
    assert.equal(first('=IF(TRUE,A1:A3,2,3)&"!"'), "#ERROR!");
    assert.equal(first('=COUNTIF(LET(x,A1),">0")'), "#ERROR!");
  });
});

const SKIP = /^(?:RAND|RANDBETWEEN|RANDARRAY|NOW|TODAY|INDIRECT|LAMBDA|LET|IF|IFS|IFERROR|IFNA|CHOOSE|SWITCH)$/;
const NAMES = functionRegistry
  .getAllFunctions()
  // The engine's internal calls stand for text it writes (a LAMBDA call deferred), not functions read over references.
  .filter(({ name, internal }) => !SKIP.test(name) && internal !== true)
  .map(({ name, minArgs, maxArgs }) => ({ name, least: Math.max(1, minArgs ?? 1), most: maxArgs }));
const REFERENCES = ["A1", "A3", "A1:A3", "B1:B3", "A1:B3", "A2:B4", "B2"];
const OTHERS = ["2", '">0"', "1", "0", '"x"', "3"];
const WRAPS = ["IF(TRUE,#)", "CHOOSE(1,#)", "SWITCH(1,1,#)", "IFS(TRUE,#)", "LET(x,#,x)", "IF(FALSE,0,#)"];
const MOST_GENERATED_ARGUMENTS = 3;
const GENERATED_FORMULAS = 150;
const baseSeed = Number(process.env["RANGE_CHOICE_SEED"] ?? Date.now() % 1_000_000);

describe(`a chosen reference reads as the reference written (seed ${baseSeed})`, () => {
  it("over generated calls of the registered functions", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const { name, least, most } = pick(random, NAMES);
      const count = Math.min(least + Math.floor(random() * 2), most ?? MOST_GENERATED_ARGUMENTS, Math.max(least, MOST_GENERATED_ARGUMENTS));
      const args = Array.from({ length: count }, (_, at) => (at === 0 ? pick(random, REFERENCES) : pick(random, [...REFERENCES, ...OTHERS])));
      const at = Math.floor(random() * count);
      const reference = REFERENCES.includes(args[at] ?? "") ? (args[at] ?? "A1") : pick(random, REFERENCES);
      const written = args.map((arg, index) => (index === at ? reference : arg));
      const wrapped = written.map((arg, index) => (index === at ? pick(random, WRAPS).replace("#", arg) : arg));
      const formula = `=${name}(${wrapped.join(",")})`;
      assert.deepEqual(spilled(formula), spilled(`=${name}(${written.join(",")})`), `seed ${baseSeed}: ${formula}`);
    });
  });
});
