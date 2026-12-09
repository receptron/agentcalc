// LAMBDA's optional `[y]` parameters, a LAMBDA a call answers called at once, and a left-out parameter read
// as blank (#707), against Excel's recorded answers (tests/engine/fixtures/lambda-optional-excel.json).
// The generated check: for any parameters, some optional, and any number of arguments, the call is
// #VALUE! exactly when a required one is left out or there are too many, and otherwise ISOMITTED marks
// the left-out ones and the given ones add up, written inline, through LET, bracketed and curried.
// Rerun with LAMBDA_OPTIONAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, expectAll } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { acceptsArgumentCount, isOmittedText, parameterOf, writtenParameter, type Parameter } from "../../src/engine/lambdaParameters.ts";
import { inlineLambdaCalls, parseLambda, unbracketCalledLambdas } from "../../src/engine/nameBinding.ts";
import { OMITTED_ARGUMENT } from "../../src/engine/boundNames.ts";

describe("LAMBDA against Excel's recorded answers", () => {
  recordedCases("lambda-optional-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("a LAMBDA parameter", () => {
  it("is a valid name, or one in square brackets for an optional one", () => {
    assert.deepEqual(parameterOf("x"), { name: "x", optional: false });
    assert.deepEqual(parameterOf(" [ y ] "), { name: "y", optional: true });
    assert.deepEqual(parameterOf("[total.2]"), { name: "total.2", optional: true });
    assert.equal(writtenParameter({ name: "y", optional: true }), "[y]");
    assert.equal(writtenParameter({ name: "y", optional: false }), "y");
  });

  it("is refused when its name is not valid, bracketed or not", () => {
    ["", "[]", "[A1]", "[rc]", "[[y]]", "[y", "y]", "[TRUE]", "1x", "[a b]", `[${OMITTED_ARGUMENT}]`].forEach((written) =>
      assert.equal(parameterOf(written), null, written),
    );
  });
});

const required = (name: string): Parameter => ({ name, optional: false });
const optional = (name: string): Parameter => ({ name, optional: true });

describe("how many arguments a LAMBDA takes", () => {
  it("is every parameter, less any optional ones left out at the end", () => {
    const params = [required("a"), optional("b"), optional("c")];
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((count) => acceptsArgumentCount(params, count)),
      [false, true, true, true, false],
    );
    assert.equal(acceptsArgumentCount([], 0), true);
    assert.equal(acceptsArgumentCount([], 1), false);
    assert.equal(acceptsArgumentCount([optional("a")], 0), true);
    assert.equal(acceptsArgumentCount([required("a")], -1), false);
  });

  it("refuses leaving out a required parameter after an optional one", () => {
    assert.equal(acceptsArgumentCount([optional("a"), required("b")], 1), false);
    assert.equal(acceptsArgumentCount([optional("a"), required("b")], 2), true);
  });
});

describe("an omitted parameter's text", () => {
  it("is the engine's call, however bracketed", () => {
    [OMITTED_ARGUMENT, `(${OMITTED_ARGUMENT})`, ` ((${OMITTED_ARGUMENT.toLowerCase()})) `].forEach((text) => assert.equal(isOmittedText(text), true, text));
    ["", "0", "LAMBDA.OMITTED", `${OMITTED_ARGUMENT}+1`, `"${OMITTED_ARGUMENT}"`].forEach((text) => assert.equal(isOmittedText(text), false, text));
  });
});

describe("optional parameters", () => {
  it("may be left out of the call, and ISOMITTED is then TRUE", () => {
    expectAll([
      ["=LAMBDA(x,[y],IF(ISOMITTED(y),x,x+y))(5)", 5],
      ["=LAMBDA(x,[y],IF(ISOMITTED(y),x,x+y))(5,10)", 15],
      ["=LAMBDA(x,[y],IF(ISOMITTED(y),x,x+y))(5,)", 5],
      ["=LAMBDA([x],ISOMITTED(x))()", true],
      ["=LET(f,LAMBDA(x,[y],[z],x+y*10+z*100),f(1))", 1],
      ["=LET(f,LAMBDA(x,[y],[z],x+y*10+z*100),f(1,,3))", 301],
      ["=LET(f,LAMBDA(a,[b],a&ISOMITTED(b)),g,LAMBDA(v,f(v)),g(1))", "1TRUE"],
    ]);
  });

  it("are still #VALUE! with a required parameter left out or too many arguments, and #NAME? with an invalid name", () => {
    expectAll([
      ["=LAMBDA(x,[y],x)()", 0],
      ["=LAMBDA(x,y,[z],x)(1)", "#VALUE!"],
      ["=LAMBDA([x],y,x)(1)", "#VALUE!"],
      ["=LAMBDA(x,[y],x)(1,2,3)", "#VALUE!"],
      ["=LAMBDA(x,[A1],x)(1)", "#NAME?"],
      ["=LAMBDA(x,[y],x)", "#CALC!"],
      ["=LAMBDA(x,[A1],x)", "#NAME?"],
    ]);
  });

  it("are given what MAP, REDUCE and the other callers pass, the rest left out", () => {
    assert.equal(formulaValue("=SUM(MAP({1,2,3},LAMBDA(a,[b],IF(ISOMITTED(b),a*10,0))))"), 60);
    assert.equal(formulaValue("=REDUCE(0,{1,2,3},LAMBDA(acc,v,[w],acc+v+ISOMITTED(w)))"), 9);
  });
});

describe("a left-out parameter", () => {
  it("is blank to the information functions and 0 in arithmetic", () => {
    expectAll([
      ["=LET(f,LAMBDA(a,b,ISBLANK(b)),f(3,))", true],
      ["=LAMBDA(a,[b],ISBLANK(b))(1)", true],
      ["=LAMBDA(a,[b],ISNUMBER(b))(1)", false],
      ["=LAMBDA(a,[b],TYPE(b))(1)", 1],
      ["=LAMBDA(a,[b],a+b)(1)", 1],
      ["=LAMBDA(a,b,ISBLANK(b))(1,2)", false],
      ['=LAMBDA(a,b,ISBLANK(b))(1,"")', false],
    ]);
  });
});

describe("a LAMBDA a call answers", () => {
  it("is called by the brackets after it, at any depth, inline or through LET", () => {
    expectAll([
      ["=LAMBDA(x,LAMBDA(y,x+y))(3)(4)", 7],
      ["=LAMBDA(x,LAMBDA(y,LAMBDA(z,x*100+y*10+z)))(1)(2)(3)", 123],
      ["=LET(f,LAMBDA(x,LAMBDA(y,x+y)),f(3)(4))", 7],
      ["=LET(f,LAMBDA(x,LAMBDA(y,x+y))(3),f(4))", 7],
      ["=LAMBDA(x,(LAMBDA(y,x-y)))(10)(4)", 6],
      ["=LAMBDA(x,LAMBDA(y,x+y))(3)", "#CALC!"],
      ["=LAMBDA(x,LAMBDA(y,x+y))(3)(4,5)", "#VALUE!"],
    ]);
  });

  it("and a bracketed LAMBDA called, are written without the brackets", () => {
    assert.equal(formulaValue("=(LAMBDA(x,x+1))(5)"), 6);
    assert.equal(formulaValue("=(( LAMBDA(x,x+1) ))(5)"), 6);
    assert.equal(inlineLambdaCalls("LAMBDA(x,LAMBDA(y,x+y))(3)"), "LAMBDA(y, (3)+y)");
    assert.equal(unbracketCalledLambdas("(LAMBDA(x,x))(1)+(LAMBDA(y,y))"), "LAMBDA(x,x)(1)+(LAMBDA(y,y))");
  });

  it("keeps the brackets that hold a call's arguments, and those not followed by a call", () => {
    ["SUM(LAMBDA(x,x))(1)", "LAMBDA(g,g)(LAMBDA(y,y))(1)", "LAMBDA(g,g) (LAMBDA(y,y))(1)", '"(LAMBDA(x,x))(1)"', "(LAMBDA(x,x)+1)(2)", "(LAMBDA(x,x))"].forEach(
      (text) => assert.equal(unbracketCalledLambdas(text), text, text),
    );
    assert.equal(parseLambda("(LAMBDA(x,x))"), null);
  });
});

const baseSeed = Number(process.env["LAMBDA_OPTIONAL_SEED"] ?? Date.now() % 1_000_000);
const NAMES = ["p", "q", "s", "t"];

/** A LAMBDA's parameters for a generated case: some count of names, optional from some index on. */
function generatedParameters(random: () => number): Parameter[] {
  const count = 1 + Math.floor(random() * NAMES.length);
  const optionalFrom = Math.floor(random() * (count + 1));
  return NAMES.slice(0, count).map((name, index) => ({ name, optional: index >= optionalFrom }));
}

/** What the call answers by the rules: #VALUE! when it does not take the arguments, else the body's value. */
function expectedAnswer(params: Parameter[], given: (number | null)[], answer: (given: (number | null)[]) => number): number | string {
  return acceptsArgumentCount(params, given.length) ? answer(params.map((_, index) => given[index] ?? null)) : "#VALUE!";
}

const omittedMask = (given: (number | null)[]): number => given.reduce<number>((mask, value, index) => mask + (value === null ? 2 ** index : 0), 0);
const givenSum = (given: (number | null)[]): number => given.reduce<number>((total, value) => total + (value ?? 0), 0);

/** The same call written inline, through LET, bracketed, and as a curried LAMBDA's answer. */
const callForms = (lambda: string, written: string): string[] => [
  `=${lambda}(${written})`,
  `=LET(f,${lambda},f(${written}))`,
  `=(${lambda})(${written})`,
  `=LAMBDA(unused,${lambda})(0)(${written})`,
];

describe(`optional parameters, generated (seed ${baseSeed})`, () => {
  it("a call is #VALUE! exactly when it leaves out a required parameter or has too many arguments; else ISOMITTED marks the left-out ones", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 40 }).forEach(() => {
      const params = generatedParameters(random);
      // From one: empty brackets are one argument written empty, so no count of none can be written.
      const count = 1 + Math.floor(random() * (params.length + 1));
      const given = Array.from({ length: count }, () => (random() < 0.3 ? null : Math.floor(random() * 100)));
      const written = given.map((value) => (value === null ? "" : String(value))).join(",");
      const declared = params.map(writtenParameter).join(",");
      const marks = params.map(({ name }, index) => `ISOMITTED(${name})*${2 ** index}`).join("+");
      const sum = params.map(({ name }) => name).join("+");
      callForms(`LAMBDA(${declared},${marks})`, written).forEach((formula) =>
        assert.equal(formulaValue(formula), expectedAnswer(params, given, omittedMask), `seed ${baseSeed}: ${formula}`),
      );
      callForms(`LAMBDA(${declared},${sum})`, written).forEach((formula) =>
        assert.equal(formulaValue(formula), expectedAnswer(params, given, givenSum), `seed ${baseSeed}: ${formula}`),
      );
    });
  });
});
