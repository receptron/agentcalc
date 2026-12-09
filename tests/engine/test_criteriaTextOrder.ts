// A criteria ordering against text (`">a"`) matches the text cells that sort that way, case-insensitively,
// as Excel's COUNTIF does; it matched nothing, the text read as a number that is not one (#366).
// The generated checks: an ordering against text agrees with the `<` operator on every text cell and
// never matches anything else, and an ordering against a number is unchanged. Rerun with
// CRITERIA_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCriteria } from "../../src/engine/criteriaMatching.ts";
import { compareText } from "../../src/engine/textCollation.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const ROWS = [["b"], ["c"], ["A"], [10], ["apple"], [""]];

describe("an ordering against text", () => {
  it("counts the text cells that sort that way, in any case", () => {
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A6,">a")'), 3);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A6,"<b")'), 2);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A6,">=c")'), 1);
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A6,"<=A")'), 1);
    assert.equal(valueBelow(ROWS, '=COUNTIFS(A1:A6,">a",A1:A6,"<c")'), 2);
  });

  it("matches no number, logical value or blank", () => {
    [10, -1, true, false, ""].forEach((value) => assert.equal(parseCriteria("<zzz")(value), false, String(value)));
  });

  it("selects the cells SUMIF and AVERAGEIF add", () => {
    const rows = [
      ["b", 1],
      ["a", 2],
      ["c", 4],
    ];
    assert.equal(valueBelow(rows, '=SUMIF(A1:A3,">a",B1:B3)'), 5);
    assert.equal(valueBelow(rows, '=AVERAGEIF(A1:A3,"<c",B1:B3)'), 1.5);
  });
});

describe("an ordering against a number", () => {
  it("is unchanged, text and blanks left out", () => {
    assert.equal(valueBelow(ROWS, '=COUNTIF(A1:A6,">5")'), 1);
    assert.equal(formulaValue('=COUNTIF({1,2,3},">=2")'), 2);
  });
});

const baseSeed = Number(process.env["CRITERIA_ORDER_SEED"] ?? Date.now() % 1_000_000);
const TEXTS = ["a", "A", "b", "ab", "B2", "z", "Zeta", "x10", "é", "e", "-x", " a"];
const NUMBERS = [-2, 0, 0.5, 1, 3, 1e9];
const numberOrder = (left: number, right: number): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};
const OPERATORS: Record<string, (order: number) => boolean> = { ">": (o) => o > 0, ">=": (o) => o >= 0, "<": (o) => o < 0, "<=": (o) => o <= 0 };

describe(`generated criteria (seed ${baseSeed})`, () => {
  it("agree with comparing the values directly", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const operator = pick(random, Object.keys(OPERATORS));
      const holds = OPERATORS[operator] ?? (() => false);
      const textual = random() < 0.5;
      const target = textual ? pick(random, ["a", "b", "Zeta", "m"]) : pick(random, NUMBERS);
      const value: CellValue = random() < 0.5 ? pick(random, TEXTS) : pick(random, NUMBERS);
      const expected = textual
        ? typeof value === "string" && holds(compareText(value, String(target)))
        : typeof value === "number" && holds(numberOrder(value, Number(target)));
      assert.equal(parseCriteria(`${operator}${target}`)(value), expected, `seed ${baseSeed}: ${operator}${target} on ${JSON.stringify(value)}`);
    });
  });
});
