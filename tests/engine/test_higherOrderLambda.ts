// A LAMBDA handed to a LAMBDA and called there: through a parameter, a LET name, a LAMBDA a LAMBDA answers, and
// itself (recursion). Generated cases print their seed; rerun one with HIGHER_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import { functionValueUsesWritten } from "../../src/engine/functionValues.ts";
import { substituteName } from "../../src/engine/nameBinding.ts";
import { higherOrderCase } from "./higherOrderFormulas.ts";
import { seededRandom } from "./seededRandom.ts";

/** What `formula`, written in C1 beside A1:B3 = 1..3 and 10..30, spills. */
function answer(formula: string): CellValue[][] {
  const rows = [
    [1, 10],
    [2, 20],
    [3, 30],
  ];
  const data = rows.map((row, r) => [...row, r === 0 ? formula : ""].map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data ?? []).map((row) => row.slice(2)).filter((row) => row.some((cell) => cell !== ""));
}

const isFunctionName = (name: string): boolean => ["SUM", "MAP", "LAMBDA", "LET"].includes(name.toUpperCase());

describe("a function value handed to a call of a bound name", () => {
  it("is passed on, since the name may stand for a LAMBDA", () => {
    const formula = "LET(g,LAMBDA(h,h(3)),g(LAMBDA(x,x*2)))";
    assert.equal(functionValueUsesWritten(formula, isFunctionName), formula);
    assert.equal(functionValueUsesWritten("LAMBDA(h,h(SUM))", isFunctionName), "LAMBDA(h,h(SUM))");
  });

  it("is still a value given to a function that reads values, or to a name nothing binds", () => {
    assert.equal(functionValueUsesWritten("LET(g,1,SUM(LAMBDA(x,x)))", isFunctionName), "LET(g,1,SUM(#VALUE!))");
    assert.equal(functionValueUsesWritten("g(LAMBDA(x,x))", isFunctionName), "g(#VALUE!)");
  });
});

describe("a call of a LAMBDA handed a LAMBDA", () => {
  it("is deferred until it is evaluated, so a LAMBDA handed itself is not inlined without end", () => {
    const binding = { name: "self", text: "(LAMBDA(s, s(s)))" };
    assert.equal(substituteName("self(self)", binding), "LAMBDA.APPLY(LAMBDA(s, s(s)), LAMBDA(s, s(s)))");
  });

  it("is written out at once when no argument holds a LAMBDA", () => {
    assert.equal(substituteName("h(3)", { name: "h", text: "(LAMBDA(x, x*2))" }), "((LAMBDA(x, x*2)))(3)");
  });
});

describe("Excel's answers for higher-order LAMBDAs", () => {
  const cases: [string, CellValue[][]][] = [
    ["=LET(g,LAMBDA(h,h(3)),g(LAMBDA(x,x*2)))", [[6]]],
    ["=LAMBDA(h,h(3))(LAMBDA(x,x*2))", [[6]]],
    ["=LAMBDA(a,LAMBDA(b,a+b))(1)(2)", [[3]]],
    ["=LET(dbl,LAMBDA(x,x*2),g,LAMBDA(h,h(3)),g(dbl))", [[6]]],
    ["=LET(g,LAMBDA(h,h(3)),g(SUM))", [[3]]],
    ["=LET(g,LAMBDA(h,MAP(A1:A3,h)),g(LAMBDA(x,x*2)))", [[2], [4], [6]]],
    ["=LET(g,LAMBDA(h,REDUCE(0,A1:A3,h)),g(LAMBDA(a,b,a+b)))", [[6]]],
    ["=LET(g,LAMBDA(h,x,h(h(x))),g(LAMBDA(x,x+1),5))", [[7]]],
    ["=LET(compose,LAMBDA(f,g,LAMBDA(x,f(g(x)))),compose(LAMBDA(x,x*2),LAMBDA(x,x+1))(5))", [[12]]],
    ["=LET(fact,LAMBDA(self,n,IF(n<=1,1,n*self(self,n-1))),fact(fact,5))", [[120]]],
    ["=LET(fib,LAMBDA(self,n,IF(n<2,n,self(self,n-1)+self(self,n-2))),fib(fib,10))", [[55]]],
    ["=LET(g,LAMBDA(h,h(3)),g(LAMBDA(x,y,x*y)))", [["#VALUE!"]]],
    ["=LET(g,LAMBDA(h,h(3,4)),g(LAMBDA(x,x*2)))", [["#VALUE!"]]],
    ["=LET(g,LAMBDA(h,h(3)),g(5))", [["#VALUE!"]]],
    ["=LET(g,LAMBDA(h,h(3)),g(A1))", [["#REF!"]]],
    ["=LET(g,LAMBDA(h,h),g(LAMBDA(x,x)))", [["#CALC!"]]],
    ["=LET(f,LAMBDA(s,s(s)),f(f))", [["#NUM!"]]],
    // Recorded on Mac Excel ja-JP (value_fix_misc: lambda_self_application_depth, lambda_self_application_bounded).
    ["=LET(f,LAMBDA(g,n,g(g,n+1)),f(f,1))", [["#NUM!"]]],
    ["=LET(f,LAMBDA(g,n,IF(n>10,n,g(g,n+1))),f(f,1))", [[11]]],
  ];
  cases.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(answer(formula), expected));
  });
});

const baseSeed = Number(process.env["HIGHER_ORDER_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 25;

describe(`calling a LAMBDA through a parameter answers what calling it directly answers (seed ${baseSeed})`, () => {
  it("for generated LAMBDAs, arguments and argument counts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }, () => higherOrderCase(random)).forEach((generated) => {
      const direct = answer(generated.direct);
      generated.through.forEach((formula) => assert.deepEqual(answer(formula), direct, `${formula} vs ${generated.direct}`));
    });
  });
});
