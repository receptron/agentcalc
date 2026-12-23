// Which bracket pairs change nothing: a pair goes only where the same operator tree survives without it. Rerun a
// generated case with REDUNDANT_BRACKETS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaTokens } from "../../src/engine/formulaTokens.ts";
import { withRedundantBracketsDropped } from "../../src/engine/redundantBrackets.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["REDUNDANT_BRACKETS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 500;
const MAX_DEPTH = 4;

const dropped = (text: string): string => withRedundantBracketsDropped(text, formulaTokens(text, SPREADSHEET_ERRORS));

describe("withRedundantBracketsDropped", () => {
  it("drops a pair whose operators bind at least as tightly as those beside it", () => {
    [
      ["(1/0)-B2", "1/0-B2"],
      ["(a-b)-c", "a-b-c"],
      ["(a/b)*c", "a/b*c"],
      ["(2^3)^2", "2^3^2"],
      ["(a&b)&c", "a&b&c"],
      ["(a=b)=c", "a=b=c"],
      ["(a<=b)<>c", "a<=b<>c"],
      ["(a+b)&c", "a+b&c"],
      ["x*((a*b)+c)", "x*(a*b+c)"],
      ["(FALSE-'My Sheet'!C5)-F5:F6", "FALSE-'My Sheet'!C5-F5:F6"],
    ].forEach(([written, read]) => assert.equal(dropped(written ?? ""), read, written));
  });

  it("drops a doubled pair, and a pair around one literal or call beside an operator", () => {
    [
      ["((a+b))", "(a+b)"],
      ["((a+b))-c", "a+b-c"],
      ["(((1/0)))-B2", "1/0-B2"],
      ["SUM(((A1+B1)))", "SUM((A1+B1))"],
      ["(NA())-B2", "NA()-B2"],
      ['("a")&B1', '"a"&B1'],
      ["(#N/A)+1", "#N/A+1"],
      ["{1,2}+(1/0)", "{1,2}+1/0"],
    ].forEach(([written, read]) => assert.equal(dropped(written ?? ""), read, written));
  });

  it("keeps a pair that changes the operator tree", () => {
    ["a-(b-c)", "a*(b/c)", "2^(3^2)", "a&(b&c)", "a=(b=c)", "(a&b)+c", "a<=(b<c)", "x*(a+b)"].forEach((written) =>
      assert.equal(dropped(written), written, written),
    );
  });

  it("keeps a pair beside a sign, percent, spill, range or space, and one holding more than an operand chain", () => {
    [
      "1+(1\n=2*3)",
      "1+(1\t=2*3)",
      "1+(\n1*2)-3",
      "(1/0) - A1",
      "(-2)^2",
      "-(2^2)",
      "2^(-1)",
      "-(1+2)",
      "(1)%",
      "(1+2)%",
      "(A1:B2)#",
      "(A1:B2)",
      "(A1,B1)",
      "( 1+2 )-3",
      "(A1)",
      "A1:(B2+1)",
    ].forEach((written) => assert.equal(dropped(written), written, written));
  });

  // Around a whole formula a pair is not redundant in Excel, which then does not snap a cancellation to 0.
  it("keeps a pair with no operator beside it, a call's brackets and anything inside an array literal", () => {
    ["(0.5-0.4-0.1)", "SUM((A1+B1))", "IF((A1=1),(2*3),4)", "LAMBDA(x,(x+1))(2)", "SUM(A1)", "F(x)(y)", "{1,2;3,4}"].forEach((written) =>
      assert.equal(dropped(written), written, written),
    );
  });
});

describe("withRedundantBracketsDropped on text it leaves alone or reads apart", () => {
  it("keeps every pair where dropping one would join tokens, or beside an unresolved square bracket", () => {
    ["1E-(3*4)", "1e+(2^3)", "1E-(B1*4)", "1E-((1+2)*4)", "(1+2)-1E-(SUM(3)*4)", "{{2},(3*4)+1}", "T[X+(1)+Y]", "1+(T[Col]=2*3)", "(1+2)-T[a]"].forEach(
      (written) => assert.equal(dropped(written), written, written),
    );
  });

  it("reads whitespace inside a call within a pair as the call's own", () => {
    assert.equal(dropped("1+(SUM(1, 2))+3"), "1+SUM(1, 2)+3");
    assert.equal(dropped("(1+(2 * 3))-4"), "1+(2 * 3)-4");
  });

  it("leaves text that does not pair as written", () => {
    ["", "(", ")", "(1+2", "1+2)", ")(", '"(1)"&(2'].forEach((written) => assert.equal(dropped(written), written, written));
  });
});

type Expression = string | { readonly operator: string; readonly left: Expression; readonly right: Expression };

const BINDING: Readonly<Record<string, number>> = { "^": 4, "*": 3, "/": 3, "+": 2, "-": 2, "&": 1, "=": 0, "<": 0, ">=": 0, "<>": 0 };
const OPERATORS = Object.keys(BINDING);
const LEAVES = ["A1", "B2", "2", '"x"', "#N/A", "NA()", "SUM(A1,2)", "'My Sheet'!C5", "A1:B2"];
const bindingOf = (expression: Expression): number => (typeof expression === "string" ? Number.POSITIVE_INFINITY : (BINDING[expression.operator] ?? 0));

const expressionOf = (random: Random, depth: number): Expression =>
  depth === 0 || random() < 0.3
    ? pick(random, LEAVES)
    : { operator: pick(random, OPERATORS), left: expressionOf(random, depth - 1), right: expressionOf(random, depth - 1) };

/** `expression` written with the brackets its tree needs, and with `extra` deciding where a redundant pair is added. */
function written(expression: Expression, extra: () => boolean): string {
  if (typeof expression === "string") return expression;
  const binding = bindingOf(expression);
  const side = (operand: Expression, needs: boolean): string => {
    const text = written(operand, extra);
    const addsPair = typeof operand !== "string" || !/^[A-Z]+\d+$|:|!/.test(operand);
    return needs || (addsPair && extra()) ? `(${text})` : text;
  };
  return side(expression.left, bindingOf(expression.left) < binding) + expression.operator + side(expression.right, bindingOf(expression.right) <= binding);
}

describe("generated: redundant brackets", () => {
  it(`are all dropped, and the needed ones kept (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const expression = expressionOf(random, MAX_DEPTH);
      const minimal = written(expression, () => false);
      const padded = written(expression, () => random() < 0.4);
      const isReference = typeof expression === "string" && /^[A-Z]+\d+$|:|!/.test(expression);
      const isWrapped = !isReference && random() < 0.3;
      const [wrapped, read] = isWrapped ? [`((${padded}))`, `(${minimal})`] : [padded, minimal];
      assert.equal(dropped(minimal), minimal, `minimal ${minimal} (seed ${SEED})`);
      assert.equal(dropped(wrapped), read, `${wrapped} (seed ${SEED})`);
      assert.equal(dropped(dropped(wrapped)), read, `idempotent ${wrapped} (seed ${SEED})`);
    });
  });
});
