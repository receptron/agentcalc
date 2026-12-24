// A calculation at a range place that may draw and answers one error fails the call with that error where the call reads
// it, as the same calculation drawing nothing fails ahead of the call (#597), evaluated once and left to right.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checksErrorWhereRead, errorReadKeys, type ErrorReadTests } from "../../src/engine/rangeErrorReads.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { shownChart, valuesOn } from "./formulaAnswers.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 4 }]] };

/** What `formula` answers alone in the first cell of the formula sheet, its draws seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

/** `formula`'s answer, an error read as "E", and the cell's next draw after it. */
const withNextDraw = (formula: string): CellValue => answer(`=IFERROR(${formula},"E")&"|"&RAND()`);

const DRAWS = ["RANDBETWEEN(1,100)", "REDUCE(1,{100},RANDBETWEEN)", "RAND()"];
const DRAWLESS = "ABS(1)";
const failing = (draw: string): string[] => [`IF(TRUE,1/0,${draw})`, `IF(${draw}>0,1/0,1)`];

const CALLS = [
  "SUMIF(@,1)",
  "SUMIF(@,1,@)",
  "COUNTIF(@,1)",
  "COUNTIFS(@,1,@,2)",
  "SUMIF(@,1,MAP({1;2},ABS))",
  "SUMIF(@,1,NA())",
  "SUMIF(@,1,#N/A)",
  "SUMIF({1;2},1,@)",
  "COUNTIFS(ABS(1),1,@,1,@,2)",
  "COUNTBLANK(@)",
];

describe("a range argument that may draw and is an error", () => {
  DRAWS.flatMap(failing).forEach((choice) => {
    it(`fails the call with its error: ${choice}`, () => {
      CALLS.forEach((call) => assert.equal(answer(`=${call.replaceAll("@", choice)}`), "#DIV/0!", call));
    });
  });

  it("answers as the same choice drawing nothing", () => {
    failing(DRAWLESS).forEach((choice) => CALLS.forEach((call) => assert.equal(answer(`=${call.replaceAll("@", choice)}`), "#DIV/0!", call)));
  });

  it("fails with the error it is, not the one a later range place is", () => {
    assert.equal(answer("=SUMIF(IF(TRUE,NA(),RAND()),1,1/0)"), "#N/A");
    assert.equal(answer("=COUNTIFS(IF(TRUE,NA(),RAND()),1,1/0,1)"), "#N/A");
  });

  it("keeps a chart or Database call's error, with the chart the cell shows unchanged", () => {
    ["SPARKLINE", "DSUM"].forEach((name) => {
      const called = name === "DSUM" ? `DSUM(RANDBETWEEN(1,100),1,1)` : `SPARKLINE(RANDBETWEEN(1,100))`;
      assert.equal(answer(`=COUNTIF(IF(TRUE,1/0,${called}),1)`), "#DIV/0!", name);
    });
    assert.deepEqual(shownChart("=IF(COUNTIF(IF(RAND()>2,1/0,SPARKLINE({1,2})),1)=0,SPARKLINE({5,6}))"), [5, 6]);
  });
});

describe("a range argument that may draw and is no error", () => {
  const [, secondDraw] = String(answer('=RAND()&"|"&RAND()')).split("|");

  it("is evaluated once by the call, however often the call reads it", () => {
    ["COUNTIF(@,1)", "SUMIF(@,1,@)", "COUNTIFS(@,1,@,1)", "COUNTBLANK(@)"].forEach((call) => {
      const [, next] = String(withNextDraw(call.replaceAll("@", "IF(RAND()>2,1/0,1)"))).split("|");
      assert.equal(next, secondDraw, call);
    });
  });

  it("is read as before", () => {
    assert.equal(answer("=COUNTIF(IF(RAND()>2,1/0,1),1)"), 0);
    assert.equal(answer("=COUNTIF(IF(RAND()<2,S!A1:A3,1/0),1)"), 1);
  });
});

describe("nested calls reading a drawn table", () => {
  /** How many times RANDBETWEEN is called while `formula` is calculated. */
  const drawsIn = (formula: string): number => {
    const definition = functionRegistry.get("RANDBETWEEN");
    assert.ok(definition);
    const calls: number[] = [];
    functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
    try {
      answer(formula);
    } finally {
      functionRegistry.register(definition);
    }
    return calls.length;
  };
  const nested = (depth: number, wrap: (inner: string) => string): string =>
    Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), "IF(RANDBETWEEN(1,100)>50,{1;2},{4;2})");
  const DEPTHS = [1, 2, 3, 4, 5, 6];
  // A level evaluates its drawn table once for each place it is written at.
  const PER_LEVEL = 2;

  it("evaluates each level at most as often as there are levels", () => {
    [(inner: string) => `COUNTIF(${inner},1)`, (inner: string) => `SUMIF(${inner},1)`, (inner: string) => `SUMIF(${inner},1,${inner})`].forEach((wrap) =>
      DEPTHS.forEach((depth) => assert.ok(drawsIn(`=${nested(depth, wrap)}`) <= PER_LEVEL * depth, `${wrap("x")} at depth ${depth}`)),
    );
  });
});

describe("which range arguments wait for the call's reading", () => {
  const tests = (drawing: readonly string[]): ErrorReadTests => ({
    decidedAhead: (inner) => !drawing.includes(inner),
    answersTable: (inner) => inner.startsWith("{"),
  });
  const keys = (name: string, args: string[], drawing: string[]): string[] => [...errorReadKeys(name, args, tests(drawing), (arg) => arg)];

  it("picks a drawing one-value argument and every one-value range place after it", () => {
    assert.deepEqual(keys("SUMIF", ["D", "1", "NA()"], ["D"]), ["D", "NA()"]);
    assert.deepEqual(keys("COUNTIFS", ["ABS(1)", "1", "D", "1", "#N/A", "2"], ["D"]), ["D", "#N/A"]);
    assert.deepEqual(keys("SUMIF", ["(D)", "1"], ["D"]), ["D"]);
  });

  it("leaves references, unions, tables, empty places, criteria and calls drawing nothing to the call", () => {
    assert.deepEqual(keys("SUMIF", ["NA()", "1", "ABS(1)"], []), []);
    assert.deepEqual(keys("SUMIF", ["D", "D", "A1:A3"], ["D"]), ["D"]);
    assert.deepEqual(keys("COUNTIFS", ["D", "1", "(A1,B1)", "1", "{1;2}", "1"], ["D"]), ["D"]);
    assert.deepEqual(keys("COUNTIF", ["", "D"], ["D"]), []);
    assert.deepEqual(keys("SUM", ["D"], ["D"]), []);
    assert.deepEqual(keys("COUNTIFS", ["D", "1", "D"], ["D"]), []);
    assert.deepEqual(keys("COUNTBLANK", ["A1:D"], ["A1:D"]), []);
    assert.deepEqual(keys("COUNTIF", ["D", '"a:b"'], ["D"]), ["D"]);
  });

  it("checks a key picked, or a branch of one that is no reference", () => {
    const picked = new Set(["IF(RAND()>2,1,#N/A)"]);
    assert.equal(checksErrorWhereRead("IF(RAND()>2,1,#N/A)", picked), true);
    assert.equal(checksErrorWhereRead("#N/A", picked), true);
    const unchecked: readonly (readonly [string, ReadonlySet<string>])[] = [
      ["A1", new Set(["IF(RAND()>2,A1,1)"])],
      ["(A1,B1)", new Set(["IF(RAND()>2,(A1,B1),1)"])],
      ["", picked],
      ["NA()", picked],
      ["#N/A", new Set<string>()],
    ];
    unchecked.forEach(([key, keys]) => assert.equal(checksErrorWhereRead(key, keys), false, key));
  });
});
