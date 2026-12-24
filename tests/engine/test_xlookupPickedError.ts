// An aggregate reading XLOOKUP whole answers the error its lookup array calculates to, as the call alone does and as
// Excel does, rather than its if_not_found (#557): a draw that fails, a deterministic calculation that fails and a
// written error alike. A lookup array that is a reference, or a table holding an error, still falls back.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

const STORED = { name: "S", data: [[{ v: 1 }, { v: null }, { v: 9 }, { v: "=NA()" }]] };

const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

const FAILING_LOOKUPS = ["RANDARRAY(-1)", "SEQUENCE(-1)", "NA()", "1/0", "{#N/A}", "IF(TRUE,NA())"];
const READERS = ["SUM(%s)", "AVERAGE(%s)", "MAX(%s)", "COUNT(%s)", "LET(v,%s,SUM(v))"];

const lookup = (array: string): string => `XLOOKUP(1,${array},S!B1,9)`;

describe("an aggregate reading XLOOKUP over a lookup array that fails", () => {
  it("answers the error the call alone answers", () => {
    FAILING_LOOKUPS.forEach((array) => {
      const alone = answer(`=${lookup(array)}`);
      assert.match(String(alone), /^#/, array);
      READERS.forEach((reader) => assert.equal(answer(`=${reader.replace("%s", lookup(array))}`), alone, `${reader} ${array}`));
    });
  });

  it("falls back where the lookup array is a reference or a table holding an error", () => {
    ["XLOOKUP(1,S!D1,S!B1,9)", "XLOOKUP(1,{#N/A,2},S!B1:C1,9)", "XLOOKUP(1,{2},S!B1,9)"].forEach((call) => assert.equal(answer(`=SUM(${call})`), 9, call));
  });
});

describe("a lookup array that finds nothing", () => {
  it("is calculated no more often to pick the if_not_found than to answer the whole call", () => {
    const abs = functionRegistry.get("ABS");
    assert.ok(abs);
    const calls = { count: 0 };
    functionRegistry.register({ ...abs, handler: (args, context) => ((calls.count += 1), abs.handler(args, context)) });
    const counted = (formula: string): number => ((calls.count = 0), answer(formula), calls.count);
    try {
      const picked = counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(3)),S!A1:A3,7))");
      assert.ok(picked <= counted("=SUM(XLOOKUP(9,ABS(SEQUENCE(3)),S!A1:A3))"), String(picked));
    } finally {
      functionRegistry.register(abs);
    }
  });
});
