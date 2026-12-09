// A function over a list of values reads an argument written empty as Excel does: as 0 for most
// (`=AVERAGE(3,4,,6,7)` is 4, `=COUNT(,)` is 2), as #VALUE! for MODE, and PRODUCT leaves it out.
// Expected answers are Excel's, as formulon recorded them. The generated check compares a call
// holding an empty argument with the same call holding the literal it is read as; rerun one seed
// with EMPTY_LIST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emptyListReading } from "../../src/engine/emptyListArgument.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("emptyListReading", () => {
  it("reads an empty argument as 0 for the averaging, spread and counting functions", () => {
    ["AVERAGE", "MIN", "MAXA", "COUNT", "COUNTA", "MEDIAN", "STDEV.S", "VARPA", "GEOMEAN", "KURT"].forEach((name) =>
      assert.equal(emptyListReading(name), "zero", name),
    );
  });

  it("reads it as #VALUE! for MODE, and leaves it out for every other function", () => {
    assert.equal(emptyListReading("MODE"), "valueError");
    assert.equal(emptyListReading("MODE.MULT"), "valueError");
    ["PRODUCT", "SUM", "SUBTOTAL", "GCD", "CONCAT", "average", ""].forEach((name) => assert.equal(emptyListReading(name), "leftOut", name));
  });
});

describe("an empty argument in a list of values", () => {
  it("answers as Excel does", () => {
    expectAll([
      ["=AVERAGE(3,4,,6,7)", 4],
      ["=MIN(3,4,,6,7)", 0],
      ["=MAXA(-3,,-6)", 0],
      ["=COUNT(3,4,,6,7)", 5],
      ["=COUNT(,)", 2],
      ["=COUNTA(3,,4)", 3],
      ["=COUNTA(,)", 2],
      ["=MEDIAN(,)", 0],
      ["=DEVSQ(3,4,,6,7)", 30],
      ["=VAR.S(3,4,,6,7)", 7.5],
      ['=STDEV.S("3",4,,6)', 2.5],
      ["=AVERAGEA(3,,6)", 3],
      ["=GEOMEAN(3,4,,6,7)", "#NUM!"],
      ["=HARMEAN(3,4,,6,7)", "#NUM!"],
      ["=MODE(3,3,,6)", "#VALUE!"],
      ["=MODE.SNGL(3,4,,6,7)", "#VALUE!"],
      ["=PRODUCT(3,4,,6,7)", 504],
      ["=PRODUCT(,2)", 2],
    ]);
  });

  it("is left out of SUBTOTAL's and AGGREGATE's references", () => {
    expectAll([
      ["=SUBTOTAL(1,4,,2)", 3],
      // Two blank cells averaged: #DIV/0! with the empty argument left out, 0 were it read as 0.
      ["=AGGREGATE(1,0,Z90,,Z91)", "#DIV/0!"],
    ]);
  });
});

const baseSeed = Number(process.env["EMPTY_LIST_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const NAMES = ["AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "MEDIAN", "STDEV.S", "VAR.P", "AVEDEV", "SKEW", "AVERAGEA", "MINA", "MODE", "PRODUCT", "SUM"];
const VALUES = ["1", "2", "3", "4.5", "-1", "0", "7", '"3"', "TRUE", "{1,2}", "1/0"];
const LITERAL = { zero: "0", valueError: '"a"+0', leftOut: null } as const;

describe(`an empty argument beside other values (seed ${baseSeed})`, () => {
  it("answers as the literal it is read as, or as if left out", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const name = pick(random, NAMES);
      const values = Array.from({ length: 2 + Math.floor(random() * 4) }, () => pick(random, VALUES));
      const place = Math.floor(random() * (values.length + 1));
      const call = (empty: string | null): string =>
        `=${name}(${[...values.slice(0, place), ...(empty === null ? [] : [empty]), ...values.slice(place)].join(",")})`;
      const literal = LITERAL[emptyListReading(name)];
      assert.deepEqual(formulaValue(call("")), formulaValue(call(literal)), `seed ${baseSeed}: ${call("")}`);
    });
  });
});
