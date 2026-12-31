// Which LAMBDA calls, written in, are a calculation of value operators alone over literals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { areLiteralArguments, isLiteralText, isOperatorCall as isOperatorCallAsked, literalArgumentsAsked } from "../../src/engine/operatorLambdaBody.ts";

/** `isOperatorCall` with the call's arguments written out. */
const isOperatorCall = (body: string, parameters: readonly string[], argumentTexts: readonly string[]): boolean =>
  isOperatorCallAsked(body, parameters, () => areLiteralArguments(argumentTexts));

// Long enough that reading the body or an argument once per piece would show as a slow test.
const LONG_BODY_TERMS = 20000;

// A body, the LAMBDA's parameters and the arguments its call writes.
type Call = readonly [string, readonly string[], readonly string[]];

const LITERAL_ARGUMENTS = ["5", "-5", " - 2 ", "+-3", '"t"', '"a\\"b"', "TRUE", "1.5E3", ".5", "1."];
const OTHER_ARGUMENTS = [
  "A1",
  "(A1,B1)",
  "A1:B2",
  "Missing!A1",
  "RAND()",
  "SUM(1)",
  "",
  "1+1",
  "LAMBDA(q,q)",
  "{1,2}",
  "#N/A",
  "x",
  '"open',
  '"',
  '"a\\"',
  '"a""b"',
  "(2)",
  "-(5)",
  "(-5)",
  "5%",
];

const PARAMETER_BODIES: readonly (readonly [string, readonly string[]])[] = [
  ["rc*2", ["rc"]],
  ["-rc", ["rc"]],
  ["(-rc)", ["rc"]],
  ["rc%", ["rc"]],
  ["rc^-2", ["rc"]],
  ["rc*-+-2", ["rc"]],
  ['rc&"x"', ["rc"]],
  ['"a\\"b"&rc', ["rc"]],
  ["rc<=1", ["rc"]],
  ["rc>=2", ["rc"]],
  ["rc<2", ["rc"]],
  ["rc>2", ["rc"]],
  ["rc/2", ["rc"]],
  ["rc+.5", ["rc"]],
  ["rc<>1", ["rc"]],
  ["rc=rc", ["rc"]],
  ["rc+TRUE", ["rc"]],
  ["((rc))*(2)", ["rc"]],
  ["RC + 1", ["rc"]],
  ["I1+1", ["I1"]],
  ["ı1*2", ["ı1"]],
];

const CONSTANT_BODIES = ["1+2", "(1)", "+1", "-1", '"a"&"b"', '"a\\"b"&"c"', "TRUE=FALSE", "2%"];

const REFUSED: readonly (readonly [string, readonly string[], string])[] = [
  ["rc", ["rc"], "the argument itself"],
  ["(rc)", ["rc"], "the argument itself, bracketed"],
  ["((rc))", ["rc"], "the argument itself, bracketed twice"],
  ["+rc", ["rc"], "a sign + keeps a reference"],
  ["rc rc", ["rc"], "a space between operands intersects"],
  ["rc< =1", ["rc"], "a comparison split by a space"],
  ["rc+", ["rc"], "an operator without its operand"],
  ["(rc+1", ["rc"], "an open bracket"],
  ["rc)+1", ["rc"], "a stray bracket"],
  ["()", ["rc"], "an empty bracket"],
  ["", ["rc"], "an empty body"],
  ["   ", ["rc"], "a body of spaces"],
  ["A1+1", ["rc"], "a cell"],
  ["rc+A1:B2", ["rc"], "a range"],
  ["(A1,B1)", ["rc"], "a union"],
  ["Missing!A1+rc", ["rc"], "a sheet"],
  ["SUM(rc)", ["rc"], "a call"],
  ["rc(1)", ["rc"], "a parameter called"],
  ["TRUE()+rc", ["rc"], "a logical called"],
  ["2(rc)", ["rc"], "a number called"],
  ["RAND()*rc", ["rc"], "a draw"],
  ["{1,2}*rc", ["rc"], "an array"],
  ["#N/A+rc", ["rc"], "an error literal"],
  ["y+1", ["rc"], "another name"],
  ["rc+\\1", ["rc"], "a backslash outside a text"],
  ['"open&rc', ["rc"], "an unclosed text"],
  ['"a""b"&rc', ["rc"], "two texts side by side, as the evaluator reads doubled quotes"],
  ["'s'!A1+rc", ["rc"], "a quoted sheet"],
  ["rc@", ["rc"], "an operator outside the value operators"],
  ["rc%2", ["rc"], "an operand after a percent"],
  ["rc<>=1", ["rc"], "two comparisons side by side"],
  ["rc<=>1", ["rc"], "two comparisons side by side, the other way"],
  ["+(rc*2)", ["rc"], "no value operator outside the brackets wrapping it whole"],
  ['rc&"', ["rc"], "a quote never closed"],
  ['rc&"a\\"', ["rc"], "a text whose last quote is escaped"],
];

describe("isOperatorCall", () => {
  it("permits a body of value operators over literals and the parameters, called with literals", () => {
    const calls: Call[] = PARAMETER_BODIES.flatMap(([body, parameters]) => LITERAL_ARGUMENTS.map((argument): Call => [body, parameters, [argument]]));
    calls.forEach(([body, parameters, args]) => assert.equal(isOperatorCall(body, parameters, args), true, `${body} (${args.join(",")})`));
    assert.equal(isOperatorCall("x*rc", ["x", "rc"], ["2", '"t"']), true);
  });

  it("refuses such a body called with anything but literals, which would be read in the parameter's place", () => {
    PARAMETER_BODIES.forEach(([body, parameters]) =>
      OTHER_ARGUMENTS.forEach((argument) => assert.equal(isOperatorCall(body, parameters, [argument]), false, `${body} (${argument})`)),
    );
    assert.equal(isOperatorCall("x*rc", ["x", "rc"], ["2", "A1"]), false);
    assert.equal(isOperatorCall("x*rc", ["x", "rc"], ["A1", "2"]), false, "a literal after it does not make up for it");
  });

  it("permits a body naming no parameter, whatever the call writes", () => {
    CONSTANT_BODIES.forEach((body) =>
      [...LITERAL_ARGUMENTS, ...OTHER_ARGUMENTS].forEach((argument) => assert.equal(isOperatorCall(body, ["rc"], [argument]), true, body)),
    );
  });

  it("asks whether the arguments are literals only of a body naming a parameter", () => {
    const asked = { count: 0 };
    const areLiteral = (): boolean => (asked.count += 1) > 0;
    assert.equal(isOperatorCallAsked("1+2", ["rc"], areLiteral), true);
    assert.equal(asked.count, 0);
    assert.equal(isOperatorCallAsked("rc*2", ["rc"], areLiteral), true);
    assert.equal(asked.count, 1);
  });

  it("refuses every other body, even called with a literal", () => {
    REFUSED.forEach(([body, parameters, why]) => assert.equal(isOperatorCall(body, parameters, ["5"]), false, `${body}: ${why}`));
  });

  it("reads a long body in one pass", () => {
    const longBody = `${"1+".repeat(LONG_BODY_TERMS)}rc`;
    assert.equal(isOperatorCall(longBody, ["rc"], ["5"]), true);
    assert.equal(isOperatorCall(`${"(".repeat(LONG_BODY_TERMS)}-rc${")".repeat(LONG_BODY_TERMS)}`, ["rc"], ["5"]), true);
    assert.equal(isOperatorCall("rc*2", ["rc"], [`${"-".repeat(LONG_BODY_TERMS)}5`]), true);
    assert.equal(isOperatorCall("rc*2", ["rc"], [`${"(".repeat(LONG_BODY_TERMS)}5${")".repeat(LONG_BODY_TERMS)}`]), false);
  });
});

describe("literalArgumentsAsked", () => {
  it("reads the call's arguments at most once however often it is asked", () => {
    [
      ["5", true],
      ["A1", false],
      ["2,-3", true],
      ["2,A1", false],
    ].forEach(([list, expected]) => {
      const reads = { count: 0 };
      const split = (text: string): string[] => {
        reads.count += 1;
        return text.split(",");
      };
      const asked = literalArgumentsAsked(String(list), split);
      assert.equal(reads.count, 0, "nothing is read until it is asked");
      assert.deepEqual([asked(), asked(), asked()], [expected, expected, expected], String(list));
      assert.equal(reads.count, 1, String(list));
    });
  });
});

describe("isLiteralText", () => {
  it("is a number, a logical or one double-quoted text in either text form", () => {
    ["1", "1.5E3", "TRUE", "false", '"t"', '"a""b"', '"a\\"b"'].forEach((text) => assert.equal(isLiteralText(text), true, text));
    ["-1", "(1)", "A1", '"open', "'s'", "", "1+1"].forEach((text) => assert.equal(isLiteralText(text), false, text));
  });
});
