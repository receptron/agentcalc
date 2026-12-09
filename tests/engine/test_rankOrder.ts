// RANK's order argument: a number (not 0 ascending), a logical or a blank cell; any text, numeric text
// included, is #VALUE!, as Excel records (#1012). Rerun with RANK_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { rankOrderAscending } from "../../src/engine/rankOrder.ts";
import { DIV_ZERO_ERROR, NA_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { answerBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const DATA = [30, 20, 10];

describe("rankOrderAscending", () => {
  it("reads a number not 0 and TRUE as ascending", () => {
    [1, -1, 0.5, -0.5, 1e300].forEach((order) => assert.equal(rankOrderAscending(order), true, String(order)));
    assert.equal(rankOrderAscending(true), true);
  });

  it("reads 0, FALSE and a blank element as descending", () => {
    [0, -0, false, BLANK_ELEMENT].forEach((order) => assert.equal(rankOrderAscending(order), false, String(order)));
  });

  it("refuses any text, numeric text and empty text included", () => {
    ["0", "1", " 1 ", "", " ", "asc", "TRUE", "1E3"].forEach((order) => assert.equal(rankOrderAscending(order), VALUE_ERROR, order));
  });

  it("answers an error as itself", () => {
    [DIV_ZERO_ERROR, NA_ERROR, REF_ERROR].forEach((error) => assert.equal(rankOrderAscending(error), error, error.code));
  });
});

describe("RANK with a text order, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  it("answers #VALUE! for numeric text", () => {
    assert.equal(answerBeside(DATA, '=RANK(20, A1:A3, "0")'), "#VALUE!");
    assert.equal(answerBeside(DATA, '=RANK(20, A1:A3, "1")'), "#VALUE!");
    assert.equal(answerBeside(DATA, '=RANK(20, A1:A3, "asc")'), "#VALUE!");
  });

  it("keeps the recorded accepted orders and numeric text as the number", () => {
    const cases: [string, number][] = [
      ["=RANK(20, A1:A3, 0)", 2],
      ["=RANK(30, A1:A3, 1)", 3],
      ["=RANK(30, A1:A3, -1)", 3],
      ["=RANK(30, A1:A3, 0.5)", 3],
      ["=RANK(30, A1:A3, TRUE)", 3],
      ["=RANK(30, A1:A3, FALSE)", 1],
      ["=RANK(30, A1:A3, Z9)", 1],
      ['=RANK("20", A1:A3, 0)', 2],
    ];
    cases.forEach(([formula, expected]) => assert.equal(answerBeside(DATA, formula), expected, formula));
  });

  it("does the same in RANK.EQ and RANK.AVG", () => {
    assert.equal(answerBeside(DATA, '=RANK.EQ(20, A1:A3, "1")'), "#VALUE!");
    assert.equal(answerBeside(DATA, '=RANK.AVG(20, A1:A3, "0")'), "#VALUE!");
    assert.equal(answerBeside(DATA, "=RANK.AVG(30, A1:A3, 1)"), 3);
  });
});

const baseSeed = Number(process.env["RANK_ORDER_SEED"] ?? Date.now() % 1_000_000);
const FUNCTIONS = ["RANK", "RANK.EQ", "RANK.AVG"];
const ORDERS: { written: string; ascending: boolean | "#VALUE!" | "#DIV/0!" }[] = [
  { written: "0", ascending: false },
  { written: "1", ascending: true },
  { written: "-2.5", ascending: true },
  { written: "TRUE", ascending: true },
  { written: "FALSE", ascending: false },
  { written: "Z9", ascending: false },
  { written: '"0"', ascending: "#VALUE!" },
  { written: '"1"', ascending: "#VALUE!" },
  { written: '""', ascending: "#VALUE!" },
  { written: '"x"', ascending: "#VALUE!" },
  { written: '"1"&""', ascending: "#VALUE!" },
  { written: "1/0", ascending: "#DIV/0!" },
];
const VALUES_PER_COLUMN = 6;
const VALUE_POOL = [1, 2, 2, 3, 5, 8];

/** RANK written out independently: equal values share the best rank, RANK.AVG their mean. */
function expectedRank(name: string, target: number, values: number[], ascending: boolean): number | string {
  const ties = values.filter((value) => value === target).length;
  if (ties === 0) return "#N/A";
  const ahead = values.filter((value) => (ascending ? value < target : value > target)).length;
  return name === "RANK.AVG" ? ahead + (ties + 1) / 2 : ahead + 1;
}

describe(`RANK orders over generated calls (seed ${baseSeed})`, () => {
  it("answers the order's error, or the rank in the order's direction", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const values = Array.from({ length: VALUES_PER_COLUMN }, () => pick(random, VALUE_POOL));
      const [name, order, target] = [pick(random, FUNCTIONS), pick(random, ORDERS), pick(random, VALUE_POOL)];
      const formula = `=${name}(${target},A1:A${VALUES_PER_COLUMN},${order.written})`;
      const expected = typeof order.ascending === "boolean" ? expectedRank(name, target, values, order.ascending) : order.ascending;
      assert.equal(answerBeside(values, formula), expected, `seed ${baseSeed}: ${formula} over ${values.join(",")}`);
    });
  });
});
