// A function answer that overflows or has no answer is #NUM!, as in Excel, never Infinity or NaN in a cell.
// The generated check calls every registered function with arguments near the largest number and
// looks at every cell. Rerun with FINITE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { finiteAnswer } from "../../src/engine/finiteAnswer.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("finiteAnswer", () => {
  it("turns a number that is not finite into #NUM!", () => {
    assert.equal(finiteAnswer(Number.POSITIVE_INFINITY), NUM_ERROR);
    assert.equal(finiteAnswer(Number.NEGATIVE_INFINITY), NUM_ERROR);
    assert.equal(finiteAnswer(Number.NaN), NUM_ERROR);
    assert.deepEqual(
      finiteAnswer([
        [1, Number.NaN],
        [Number.POSITIVE_INFINITY, "a"],
      ]),
      [
        [1, NUM_ERROR],
        [NUM_ERROR, "a"],
      ],
    );
  });

  it("leaves every other value as it is, and a table without one the same table", () => {
    [0, -0, 1e308, -1e308, Number.MIN_VALUE, "Infinity", "", true, false, VALUE_ERROR].forEach((value) => assert.equal(finiteAnswer(value), value));
    const table = [
      [1, "x"],
      [true, VALUE_ERROR],
    ];
    assert.equal(finiteAnswer(table), table);
    assert.deepEqual(finiteAnswer([]), []);
  });
});

describe("a function answer in a cell", () => {
  it("is #NUM! where the arithmetic overflows", () => {
    ["=SUM(1E308,1E308)", "=EXP(1000)", "=VAR(1E200,-1E200)", "=PRODUCT(1E200,1E200)", "=SUMPRODUCT(1E200,1E200)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("is #NUM! inside a larger formula, where it read as an undefined name", () => {
    assert.equal(formulaValue("=SUM(1E308,1E308)+1"), "#NUM!");
    assert.equal(formulaValue("=ISNUMBER(SUM(1E308,1E308))"), false);
    assert.equal(formulaValue('=IFERROR(SUM(1E308,1E308),"big")'), "big");
  });

  it("is #NUM! in the overflowing cells of a table, the others kept", () => {
    assert.deepEqual(spilledBeside("=MMULT({1E200;1},{1E200,1})", [[""]]), [
      ["#NUM!", 1e200],
      [1e200, 1],
    ]);
  });

  it("keeps the largest numbers that do not overflow", () => {
    assert.equal(formulaValue("=SUM(1E308,-1E308)"), 0);
    assert.equal(formulaValue("=MAX(1E308,-1E308)"), 1e308);
  });
});

const baseSeed = Number(process.env["FINITE_SEED"] ?? Date.now() % 1_000_000);
const ARGUMENTS = ["1E308", "-1E308", "1E300", "1E200", "1000", "-1000", "0", "0.5", "-1", "2", "A1:A3", "{1E308,1E308}"];
const FUNCTIONS = functionRegistry.getAllFunctions().filter(({ name }) => !["RAND", "RANDARRAY", "RANDBETWEEN", "NOW", "TODAY"].includes(name));
const EXTRA_ARGUMENTS = 3;

/** How many arguments to hand a function: from its least, up to a few more, within its most. */
function argumentCount(random: () => number, minArgs = 1, maxArgs = Number.POSITIVE_INFINITY): number {
  const least = Math.max(1, minArgs);
  return Math.min(maxArgs, least + Math.floor(random() * EXTRA_ARGUMENTS));
}

const isNonFinite = (value: unknown): boolean => typeof value === "number" && !Number.isFinite(value);

describe(`no function answer reaching a cell is Infinity or NaN (seed ${baseSeed})`, () => {
  it("for every registered function, called with generated arguments near the largest number", () => {
    const random = seededRandom(baseSeed);
    FUNCTIONS.forEach(({ name, minArgs, maxArgs }) => {
      const count = argumentCount(random, minArgs, maxArgs);
      const formula = `=${name}(${Array.from({ length: count }, () => pick(random, ARGUMENTS)).join(",")})`;
      const data = [
        [{ v: 1e308 }, { v: formula }],
        [{ v: 1e308 }, { v: "" }],
        [{ v: -5 }, { v: "" }],
      ];
      const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
      const cells = (sheet?.data ?? []).flat();
      assert.equal(cells.some(isNonFinite), false, `seed ${baseSeed}: ${formula}`);
    });
  });
});
