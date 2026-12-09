// Function names spelled with `_` (Google Sheets' ARRAY_CONSTRAIN), and ARRAY_CONSTRAIN itself.
// ARRAY_CONSTRAIN's documented examples: https://support.google.com/docs/answer/3267036
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DEFINABLE_FUNCTION_NAME_SOURCE, FUNCTION_NAME_SOURCE } from "../../src/engine/functionName.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/functions/index.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const isCallName = (name: string): boolean => new RegExp(`^${FUNCTION_NAME_SOURCE}$`, "i").test(name);
const isDefinableName = (name: string): boolean => new RegExp(`^${DEFINABLE_FUNCTION_NAME_SOURCE}$`, "i").test(name);

describe("a function name", () => {
  it("may hold `_` after its first letter, in any part", () => {
    ["ARRAY_CONSTRAIN", "array_constrain", "SUM", "T.DIST.2T", "PERCENTILE.INC", "A_B.C_D", "X_"].forEach((name) => assert.ok(isCallName(name), name));
  });

  it("starts with a letter and has no empty part", () => {
    ["", "_xlfn", "_XLFN.SUM", "1ABC", "A B", "A.", "A..B", "A-B", "A$1"].forEach((name) => assert.ok(!isCallName(name), name));
  });

  it("a custom function is still defined with letters and digits only", () => {
    assert.ok(isDefinableName("MOVINGAVG"));
    assert.ok(!isDefinableName("MOVING_AVG"));
  });
});

const GRID: StoredCellValue[][] = [
  [1, 2, 3],
  [4, 5, 6],
  [7, 8, 9],
];

describe("ARRAY_CONSTRAIN", () => {
  it("answers the first rows and columns", () => {
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:C3, 2, 3)", GRID), [
      [1, 2, 3],
      [4, 5, 6],
    ]);
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN({1,2;3,4}, 1, 1)", GRID), [[1]]);
    assert.deepEqual(spilledBeside("=array_constrain(A1:C3, 1, 2)", GRID), [[1, 2]]);
  });

  it("takes all of a table smaller than the counts, and truncates a count", () => {
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:B2, 10, 10)", GRID), [
      [1, 2],
      [4, 5],
    ]);
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:C3, 1.9, 2.9)", GRID), [[1, 2]]);
  });

  it("constrains another function's array", () => {
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(SORT(A1:C3, 1, -1), 2, 1)", GRID), [[7], [4]]);
  });

  it("is one array to an operator or a function taking one value, not lifted over its input", () => {
    assert.deepEqual(spilledBeside("=1+ARRAY_CONSTRAIN({1,2;3,4}, 1, 2)", GRID), [[2, 3]]);
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:C3, 2, 2)*10", GRID), [
      [10, 20],
      [40, 50],
    ]);
    assert.deepEqual(spilledBeside("=-ARRAY_CONSTRAIN(A1:C3, 1, 3)", GRID), [[-1, -2, -3]]);
    assert.deepEqual(spilledBeside("=ABS(ARRAY_CONSTRAIN({-1,-2;-3,-4}, 2, 1))", GRID), [[1], [3]]);
    assert.deepEqual(spilledBeside('=ARRAY_CONSTRAIN(A1:C3, 1, 3)&"x"', GRID), [["1x", "2x", "3x"]]);
    assert.deepEqual(spilledBeside("=a_b({1,2})+1", GRID), [["#NAME?"]]);
  });

  it("is #NUM! for a count below 1 or left empty, and passes on an error", () => {
    ["=ARRAY_CONSTRAIN(A1:C3, 0, 1)", "=ARRAY_CONSTRAIN(A1:C3, 1, -2)", "=ARRAY_CONSTRAIN(A1:C3, 0.5, 1)", "=ARRAY_CONSTRAIN(A1:C3, , 1)"].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, GRID), [["#NUM!"]], formula),
    );
    assert.deepEqual(spilledBeside('=ARRAY_CONSTRAIN(A1:C3, "x", 1)', GRID), [["#VALUE!"]]);
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:C3, NA(), 1)", GRID), [["#N/A"]]);
  });

  it("needs all three arguments, as TAKE needs its two", () => {
    assert.deepEqual(spilledBeside("=ARRAY_CONSTRAIN(A1:C3, 1)", GRID), spilledBeside("=TAKE(A1:C3)", GRID));
  });
});

const baseSeed = Number(process.env["FUNCTION_NAME_SEED"] ?? Date.now() % 1_000_000);
const CASES = 150;
const ARGUMENTS = ["A1", "A1:A3", "A1:C3", "2", "{1,2;3,4}", '"x"', "TRUE", "-1", "0.5"];
const VOLATILE = /RAND|NOW|TODAY/;
const NAMES = functionRegistry
  .getAllFunctions()
  .map((definition) => definition.name)
  .filter((name) => !name.includes("_") && !VOLATILE.test(name));

const argumentsFor = (random: () => number): string => Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(random, ARGUMENTS)).join(", ");

describe(`for generated calls (seed ${baseSeed})`, () => {
  it("a name with `_` no function has is one #NAME?, never lifted over an array", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const name = pick(random, NAMES);
      const formula = `=${random() < 0.5 ? `A_${name}` : `${name}_X`}(${argumentsFor(random)})`;
      assert.deepEqual(spilledBeside(formula, GRID), [["#NAME?"]], `seed ${baseSeed}: ${formula}`);
    });
  });

  it("a LET or LAMBDA name with `_` answers as the same name without it", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const call = `${pick(random, NAMES)}(${argumentsFor(random)})`;
      const formula = `=LET(v_a, A1:A3, f_a, LAMBDA(q_x, q_x), f_a(${call.replace("A1:A3", "v_a")}))`;
      assert.deepEqual(spilledBeside(formula, GRID), spilledBeside(formula.replaceAll("_", ""), GRID), `seed ${baseSeed}: ${formula}`);
    });
  });
});
