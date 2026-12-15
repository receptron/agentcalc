// A LAMBDA called with more or fewer arguments than it has parameters is #VALUE! where the call is
// written, through a name as well as inline, so IFERROR around it answers as in Excel.
// The generated check: a call answers the body's value exactly when the count matches, and #VALUE!
// otherwise. Rerun with ARGUMENT_COUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue } from "./formulaAnswers.ts";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { seededRandom } from "./seededRandom.ts";
import { exceedsLambdaParameters } from "../../src/engine/lambdaParameters.ts";

describe("a wrong argument count", () => {
  it("is #VALUE! through a name, where it was #NAME?", () => {
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(1,2))"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,y,x+y),g(1))"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(1,2)+1)"), "#VALUE!");
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),f,LAMBDA(h,h(1,2)),f(g))"), "#VALUE!");
  });

  it("is an error IFERROR can catch, inline as well", () => {
    assert.equal(formulaValue('=LET(g,LAMBDA(x,x),IFERROR(g(1,2),"z"))'), "z");
    assert.equal(formulaValue('=IFERROR(LAMBDA(x,x)(1,2),"z")'), "z");
    assert.equal(formulaValue("=ISERROR(LAMBDA(x,x)(1,2))"), true);
  });

  it("leaves a matching call, and an argument written empty, as they were", () => {
    assert.equal(formulaValue("=LET(g,LAMBDA(x,x),g(5))"), 5);
    assert.equal(formulaValue("=LET(g,LAMBDA(x,y,ISOMITTED(y)),g(1,))"), true);
    assert.equal(formulaValue("=LAMBDA(x,x*2)(3)"), 6);
  });
});

// Excel's LAMBDA takes 253 parameters; one written with more is #VALUE!, called or not, whatever its parameters are named.
const MOST_PARAMETERS = 253;
// More LAMBDAs side by side than a recursion per LAMBDA leaves stack for.
const SIBLING_LAMBDAS = 9000;
type Naming = "optional" | "required" | "invalid";

/** A LAMBDA of `count` parameters answering its first: x, or B1 (no valid name) for "invalid", then v_0, v_1, …. */
function lambdaOf(count: number, naming: Naming, body = "x"): string {
  const rest = Array.from({ length: count - 1 }, (_, at) => (naming === "required" ? `v_${at}` : `[v_${at}]`));
  return `LAMBDA(${[naming === "invalid" ? "B1" : "x", ...rest].join(",")},${body})`;
}

const fives = (count: number): string => Array.from({ length: count }, () => "5").join(",");

/** What `formula` answers with the workbook name F standing for `lambda`. */
function answerNamed(formula: string, lambda: string): unknown {
  const sheets: SheetData[] = [{ name: "S", data: [[{ v: formula }]], names: [{ name: "F", refersTo: `=${lambda}` }] }];
  return new SpreadsheetEngine().calculateWorkbook(sheets)[0]?.data[0]?.[0];
}

/** Each way a LAMBDA is written, called or read, as a formula: each answers #VALUE! for one over the limit. */
const USES: readonly (readonly [string, (lambda: string, count: number) => string])[] = [
  ["alone", (lambda) => `=${lambda}`],
  ["called with one argument", (lambda) => `=${lambda}(5)`],
  ["called with every argument", (lambda, count) => `=${lambda}(${fives(count)})`],
  ["called in brackets", (lambda) => `=(${lambda})(5)`],
  ["called with an error", (lambda) => `=${lambda}(NA())`],
  ["called in brackets with an error", (lambda) => `=(${lambda})(SQRT(-1))`],
  ["called through LET", (lambda) => `=LET(y,${lambda},y(5))`],
  ["called inside arithmetic", (lambda) => `=${lambda}(5)+1`],
  ["chosen by IF and called", (lambda) => `=IF(TRUE,${lambda},LAMBDA(x,x))(5)`],
  ["chosen by CHOOSE and called", (lambda) => `=CHOOSE(1,${lambda},LAMBDA(x,x))(5)`],
  ["given to MAP", (lambda) => `=MAP({5},${lambda})`],
  ["given to BYROW", (lambda) => `=BYROW({5},${lambda})`],
  ["read by DERIV.TEXT", (lambda) => `=DERIV.TEXT(${lambda.replace(/,x\)$/, ",x*x)")})`],
  ["read by CURVEFIT", (lambda) => `=CURVEFIT({1,2,3},{2,4,6},${lambda})`],
];

/** The same through a workbook name F. */
const NAMED_USES: readonly string[] = ["=F", "=F(5)", "=LET(g,F,g(5))", "=MAP({5},F)"];

/** What a #VALUE! answers where it is inspected, caught or left unchosen. */
const AS_AN_ERROR: readonly (readonly [(lambda: string) => string, unknown])[] = [
  [(lambda) => `=TYPE(${lambda})`, 16],
  [(lambda) => `=TYPE((${lambda}))`, 16],
  [(lambda) => `=LET(y,${lambda},TYPE(y))`, 16],
  [(lambda) => `=ISERROR(${lambda})`, true],
  [(lambda) => `=ERROR.TYPE(${lambda})`, 3],
  [(lambda) => `=ERROR.TYPE(${lambda}(NA()))`, 3],
  [(lambda) => `=TYPE(${lambda}(5))`, 16],
  [(lambda) => `=IFERROR(${lambda},99)`, 99],
  [(lambda) => `=IFERROR(${lambda}(5)+1,99)`, 99],
  [(lambda) => `=IFERROR(LET(y,${lambda},SUM(y(5))),99)`, 99],
  [(lambda) => `=IF(FALSE,${lambda},LAMBDA(x,x))(5)`, 5],
  [(lambda) => `=CHOOSE(2,${lambda},LAMBDA(x,x))(5)`, 5],
  [(lambda) => `=LET(f,IF(FALSE,${lambda},LAMBDA(x,x)),f(5))`, 5],
  [(lambda) => `=IF(FALSE,${lambda},ABS)(-5)`, 5],
  [(lambda) => `=LET(y,${lambda},1)`, 1],
];

describe("a LAMBDA with more parameters than a LAMBDA takes", () => {
  (["optional", "required", "invalid"] as const).forEach((naming) => {
    [MOST_PARAMETERS + 1, MOST_PARAMETERS + 2].forEach((count) => {
      const lambda = lambdaOf(count, naming);
      it(`is #VALUE! wherever it is written, ${count} parameters named ${naming}`, () => {
        USES.forEach(([use, formula]) => assert.equal(formulaValue(formula(lambda, count)), "#VALUE!", use));
        NAMED_USES.forEach((formula) => assert.equal(answerNamed(formula, lambda), "#VALUE!", formula));
      });

      it(`answers as a #VALUE! does where it is inspected, caught or not chosen, ${count} parameters named ${naming}`, () => {
        AS_AN_ERROR.forEach(([formula, expected]) => assert.equal(formulaValue(formula(lambda)), expected, formula(lambda).slice(0, 30)));
        assert.equal(answerNamed("=TYPE(F)", lambda), 16);
      });
    });
  });

  it("is left as written inside a text", () => {
    const lambda = lambdaOf(MOST_PARAMETERS + 1, "optional");
    assert.equal(formulaValue(`=LEN("${lambda}")`), lambda.length);
    assert.ok(String(formulaValue(`=LEN("😀")&"foo ${lambda} bar"`)).endsWith(`foo ${lambda} bar`));
  });

  it("is found after a text holding a character outside the Basic Multilingual Plane", () => {
    const lambda = lambdaOf(MOST_PARAMETERS + 1, "optional");
    [`=MAP("😀",${lambda})`, `=BYROW("😀",${lambda})`].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula.slice(0, 12)));
    assert.equal(formulaValue(`=${lambdaOf(MOST_PARAMETERS, "optional", '"😀"&"a,b"')}`), "#CALC!");
    assert.equal(formulaValue('=LAMBDA(x,x)("😀")&LAMBDA(x,[y],x)(5)'), "😀5");
  });

  it("is looked for without a call per LAMBDA written", () => {
    const siblings = Array.from({ length: SIBLING_LAMBDAS }, () => "LAMBDA(1)").join("+");
    assert.equal(formulaValue(`=LAMBDA(x,42)(${siblings})`), 42);
    const refused = lambdaOf(MOST_PARAMETERS + 1, "optional", "42");
    assert.equal(formulaValue(`=${refused}(${siblings})`), "#VALUE!");
    assert.equal(formulaValue(`=IFERROR(${refused}(${siblings}),99)`), 99);
  });

  it("counts parameters, not the calculation", () => {
    assert.equal(exceedsLambdaParameters(0), false);
    assert.equal(exceedsLambdaParameters(MOST_PARAMETERS), false);
    assert.equal(exceedsLambdaParameters(MOST_PARAMETERS + 1), true);
  });
});

describe("a LAMBDA made by the arguments written in", () => {
  it("is refused when the arguments written in make it (LAMBDA given as a value)", () => {
    const parameters = (count: number, first: string): string =>
      lambdaOf(count, "optional")
        .replace(/^LAMBDA\(x/, `LAMBDA(${first}`)
        .replace(/^LAMBDA\(|\)$/g, "");
    const made = (count: number, first = "x"): string => `LAMBDA(fn,fn(${parameters(count, first)}))(LAMBDA)`;
    const over = made(MOST_PARAMETERS + 1);
    [
      `=${over}`,
      `=${over}(5)`,
      `=${made(MOST_PARAMETERS + 1, "B1")}(5)`,
      `=MAP({5},${over})`,
      `=REDUCE(3,{5},${over})`,
      `=MAKEARRAY(1,1,${over})`,
      `=DERIV.TEXT(${over})`,
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula.slice(0, 20)));
    assert.equal(formulaValue(`=TYPE(${over})`), 16);
    assert.equal(formulaValue(`=IF(FALSE,${over},ABS)(-5)`), 5);
    assert.equal(answerNamed("=TYPE(F(LAMBDA))", `LAMBDA(fn,fn(${parameters(MOST_PARAMETERS + 1, "x")}))`), 16);
    assert.equal(formulaValue(`=${made(MOST_PARAMETERS)}(5)`), 5);
    assert.equal(formulaValue(`=TYPE(${made(MOST_PARAMETERS)})`), 128);
  });
});

describe("a LAMBDA made by the arguments written in, called in turn", () => {
  const optionals = (count: number): string => Array.from({ length: count }, (_, index) => `[v_${index}]`).join(",");
  const parameters = (count: number): string => `x,${optionals(count - 1)},42`;
  const manySiblings = Array.from({ length: SIBLING_LAMBDAS }, () => "LAMBDA(1)").join("+");

  it("consumes the call after it, so its arguments are never read", () => {
    const made = (count: number): string => `LAMBDA(fn,fn(${parameters(count)}))(LAMBDA)`;
    assert.equal(formulaValue(`=${made(MOST_PARAMETERS + 1)}(${manySiblings})`), "#VALUE!");
    assert.equal(formulaValue(`=IFERROR(${made(MOST_PARAMETERS + 1)}(${manySiblings}),99)`), 99);
    assert.equal(answerNamed(`=IFERROR(F(LAMBDA)(${manySiblings}),99)`, `LAMBDA(fn,fn(${parameters(MOST_PARAMETERS + 1)}))`), 99);
    assert.equal(answerNamed(`=IFERROR(F()(${manySiblings}),99)`, `LAMBDA(LAMBDA(${parameters(MOST_PARAMETERS + 1)}))`), 99);
    assert.equal(formulaValue(`=${made(MOST_PARAMETERS)}(${manySiblings})`), 42);
    assert.equal(answerNamed(`=F()(${manySiblings})`, `LAMBDA(LAMBDA(${parameters(MOST_PARAMETERS)}))`), 42);
  });

  it("takes the call after it with it when a call returns it already refused", () => {
    const over = lambdaOf(MOST_PARAMETERS + 1, "optional", "42");
    [`LAMBDA(${over})()`, `LAMBDA(x,x)(${over})`].forEach((returning) => {
      assert.equal(formulaValue(`=IFERROR(${returning}(${manySiblings}),99)`), 99, returning.slice(0, 12));
      assert.equal(formulaValue(`=ERROR.TYPE(${returning}(NA()))`), 3, returning.slice(0, 12));
    });
    const legal = lambdaOf(MOST_PARAMETERS, "optional", "42");
    assert.equal(formulaValue(`=LAMBDA(x,x)(${legal})(${manySiblings})`), 42);
  });

  it("is counted on the formula as read, so a name's quoted comma is not a parameter", () => {
    // In a workbook name the text is still Excel's: a backslash does not escape its closing quote.
    const quoted = `LAMBDA(LAMBDA(x,${optionals(MOST_PARAMETERS - 1)},"a\\"&",b)")(5))`;
    assert.equal(answerNamed("=F()", quoted), "a\\,b)");
  });
});

describe("a refused call called in turn", () => {
  it("answers #VALUE! when what it is called for is called in turn", () => {
    const curried = (count: number): string => lambdaOf(count, "optional", "LAMBDA(y,x+y)");
    const parameters = lambdaOf(MOST_PARAMETERS + 1, "optional", "LAMBDA(y,x+y)").replace(/^LAMBDA\(|\)$/g, "");
    [
      ["=F(5)(1)", "#VALUE!", 6],
      ["=IFERROR(F(5)(1),99)", 99, 6],
      ["=IF(FALSE,F(5)(1),42)", 42, 42],
      ["=(F)(5)(1)", "#VALUE!", 6],
    ].forEach(([formula, over, at]) => {
      assert.equal(answerNamed(String(formula), curried(MOST_PARAMETERS + 1)), over, String(formula));
      assert.equal(answerNamed(String(formula), curried(MOST_PARAMETERS)), at, `${String(formula)} at the limit`);
    });
    assert.equal(formulaValue(`=${curried(MOST_PARAMETERS + 1)}(5)(1)`), "#VALUE!");
    assert.equal(formulaValue(`=LET(fn,LAMBDA,g,fn(${parameters}),g(5)(NA()))`), "#VALUE!");
  });

  it("answers as before at the most parameters a LAMBDA takes", () => {
    const optional = lambdaOf(MOST_PARAMETERS, "optional");
    assert.equal(formulaValue(`=${optional}`), "#CALC!");
    assert.equal(formulaValue(`=TYPE(${optional})`), 128);
    [`=${optional}(5)`, `=LET(y,${optional},y(5))`, `=MAP({5},${optional})`, `=BYROW({5},${optional})`, `=IF(TRUE,${optional},ABS)(5)`].forEach((formula) =>
      assert.equal(formulaValue(formula), 5, formula),
    );
    ["=F(5)", "=MAP({5},F)"].forEach((formula) => assert.equal(answerNamed(formula, optional), 5, formula));
    assert.equal(formulaValue(`=${lambdaOf(MOST_PARAMETERS, "required")}(${fives(MOST_PARAMETERS)})`), 5);
    assert.equal(formulaValue(`=DERIV.TEXT(${lambdaOf(MOST_PARAMETERS, "required", "x*x")})`), "x + x");
    const invalid = lambdaOf(MOST_PARAMETERS, "invalid");
    assert.equal(formulaValue(`=${invalid}`), "#CALC!");
    [`=${invalid}(5)`, `=LET(y,${invalid},y(5))`, `=MAP({5},${invalid})`].forEach((formula) => assert.equal(formulaValue(formula), "#NAME?", formula));
  });

  it("refuses a call of the wrong count through a name, called in turn, as #VALUE!", () => {
    const named = (formula: string): unknown => answerNamed(formula, "LAMBDA(x,LAMBDA(y,x+y))");
    assert.equal(named("=F(1,2)(3)"), "#VALUE!");
    assert.equal(named("=IFERROR(F(1,2)(3),99)"), 99);
    assert.equal(named("=F(1)(3)"), 4);
    assert.equal(formulaValue("=LAMBDA(x,LAMBDA(y,y))(1,2)(NA())"), "#VALUE!");
    assert.equal(formulaValue("=ERROR.TYPE(LAMBDA(x,LAMBDA(y,y))(1,2)(NA()))"), 3);
  });

  it("is missing its calculation, not refused, when the last argument is empty", () => {
    const opened = lambdaOf(MOST_PARAMETERS + 1, "optional").replace(/x\)$/, "");
    assert.equal(formulaValue(`=${opened})`), "#CALC!");
    assert.equal(formulaValue(`=${opened} )`), "#CALC!");
  });
});

const baseSeed = Number(process.env["ARGUMENT_COUNT_SEED"] ?? Date.now() % 1_000_000);
const PARAMETERS = ["p", "q", "s", "t"];

describe(`argument counts, generated (seed ${baseSeed})`, () => {
  it("a call answers the sum of its arguments when the count matches, and #VALUE! otherwise", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 60 }).forEach(() => {
      const params = PARAMETERS.slice(0, 1 + Math.floor(random() * PARAMETERS.length));
      const given = Array.from({ length: Math.floor(random() * (PARAMETERS.length + 2)) }, () => 1 + Math.floor(random() * 9));
      const inline = random() < 0.5;
      const lambda = `LAMBDA(${params.join(",")},${params.join("+")})`;
      const formula = inline ? `=${lambda}(${given.join(",")})` : `=LET(g,${lambda},g(${given.join(",")}))`;
      const matches = given.length === params.length;
      const expected = matches ? given.reduce((total, value) => total + value, 0) : "#VALUE!";
      // One parameter called with empty brackets is one argument left out, not a wrong count.
      if (params.length === 1 && given.length === 0) return;
      assert.equal(formulaValue(formula), expected, `seed ${baseSeed}: ${formula}`);
    });
  });
});
