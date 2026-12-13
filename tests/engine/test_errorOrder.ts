// Which error an expression over several errors answers (#385). Excel evaluates an operator's left
// side first and answers its error, so `=1/0+NA()` is #DIV/0!. The evaluator threw at the first
// error of the stage it was in (calls, then written errors, then brackets, then references from the
// right), so an errored call beat an error to its left. Rerun the generated check with
// ERROR_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { operandsLeftOf } from "../../src/engine/leftOperands.ts";
import { errorAnsweredAt } from "../../src/engine/errorOrder.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const operandTexts = (prefix: string): string[] | null => operandsLeftOf(prefix)?.map(({ start, end }) => prefix.slice(start, end)) ?? null;

describe("operandsLeftOf", () => {
  it("is what a precedence parse leaves on its operand stack", () => {
    assert.deepEqual(operandTexts("1+2*3-4/"), ["1+2*3", "4"]);
    assert.deepEqual(operandTexts("1/0*(2+"), ["1/0", "2"]);
    assert.deepEqual(operandTexts("-2^"), ["-2"]);
    assert.deepEqual(operandTexts("1/0*-"), ["1/0"]);
    assert.deepEqual(operandTexts("A1&B1="), ["A1&B1"]);
    assert.deepEqual(operandTexts(""), []);
  });

  it("reads literals, errors, sheet names, exponents and brackets as one operand", () => {
    assert.deepEqual(operandTexts('"a)+"&'), ['"a)+"']);
    assert.deepEqual(operandTexts("#DIV/0!+"), ["#DIV/0!"]);
    assert.deepEqual(operandTexts("'My Sheet'!A1+"), ["'My Sheet'!A1"]);
    assert.deepEqual(operandTexts("1E+5+"), ["1E+5"]);
    assert.deepEqual(operandTexts("{1,2}+(3*4)/"), ["{1,2}", "(3*4)"]);
  });

  it("is null for a text it does not follow", () => {
    assert.equal(operandsLeftOf("SUM(1,"), null);
    assert.equal(operandsLeftOf("1+2"), null);
    assert.equal(operandsLeftOf("1)+"), null);
    assert.equal(operandsLeftOf("1,"), null);
  });
});

describe("errorAnsweredAt", () => {
  const values: Record<string, string | number> = { "1/0": "#DIV/0!", A1: "#REF!", B1: 3 };
  const reader = {
    evaluate: (operand: string) => {
      const value = values[operand] ?? (operand === "C1" ? "a" : 0);
      return typeof value === "string" && value.startsWith("#") ? spreadsheetError(value === "#REF!" ? "#REF!" : "#DIV/0!") : value;
    },
    isNumberText: (text: string) => text === "3",
  };

  it("answers the first error to the left, else the error itself", () => {
    assert.equal(errorAnsweredAt("1/0+NA()", 4, "#N/A", reader), "#DIV/0!");
    assert.equal(errorAnsweredAt("B1+A1*NA()", 6, "#N/A", reader), "#REF!");
    assert.equal(errorAnsweredAt("B1+NA()", 3, "#N/A", reader), "#N/A");
    assert.equal(errorAnsweredAt("NA()", 0, "#N/A", reader), "#N/A");
  });

  it("answers #VALUE! for text that is no number on the left of arithmetic, not beside & or =", () => {
    assert.equal(errorAnsweredAt('"a"-NA()', 4, "#N/A", reader), "#VALUE!");
    assert.equal(errorAnsweredAt("C1*NA()", 3, "#N/A", reader), "#VALUE!");
    assert.equal(errorAnsweredAt('"3"-NA()', 4, "#N/A", reader), "#N/A");
    assert.equal(errorAnsweredAt('"a"&NA()', 4, "#N/A", reader), "#N/A");
    assert.equal(errorAnsweredAt("C1=NA()", 3, "#N/A", reader), "#N/A");
  });

  it("keeps the error when the text before it is not one it follows", () => {
    assert.equal(errorAnsweredAt("SUM(1/0,NA()", 8, "#N/A", reader), "#N/A");
  });
});

// A5 answers the text "#N/A" (text, not the error); A6 holds #DIV/0! typed in (the error).
const ERRORS = [["=1/0"], ["=NA()"], [5], [""], ['="#N/A"'], ["#DIV/0!"]];

describe("an expression over several errors", () => {
  it("answers the leftmost operand's error", () => {
    assert.equal(formulaValue("=1/0+NA()"), "#DIV/0!");
    assert.equal(formulaValue("=NA()+1/0"), "#N/A");
    assert.equal(formulaValue("=(1/0)+(NA())"), "#DIV/0!");
    assert.equal(formulaValue("=SQRT(-1)+#N/A"), "#NUM!");
    assert.equal(formulaValue("=1/0&NA()"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=A1+A2"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=A2+A1"), "#N/A");
    assert.equal(valueBelow(ERRORS, '="a"-A3/0'), "#VALUE!");
    assert.equal(valueBelow(ERRORS, '="a"-NA()'), "#VALUE!");
    assert.equal(valueBelow(ERRORS, '="3"-NA()'), "#N/A");
    assert.equal(valueBelow(ERRORS, '="a"&NA()'), "#N/A");
    assert.equal(valueBelow(ERRORS, "=A1+#N/A"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=A3/A4+NA()"), "#DIV/0!");
  });

  it("reads text that spells an error as text, a typed error as that error", () => {
    assert.equal(formulaValue('="#N/A"-#NULL!'), "#VALUE!");
    assert.equal(formulaValue('="#NULL!"*NA()'), "#VALUE!");
    assert.equal(formulaValue('=("#N/A")-#NULL!'), "#VALUE!");
    assert.equal(formulaValue('=T("#N/A")^#NULL!'), "#VALUE!");
    assert.equal(formulaValue('="#N/A"&#DIV/0!'), "#DIV/0!");
    assert.equal(formulaValue('="#N/A"=#DIV/0!'), "#DIV/0!");
    assert.equal(formulaValue('="#N/A"&"x"'), "#N/Ax");
    assert.equal(formulaValue('=#NULL!-"#N/A"'), "#NULL!");
    assert.equal(formulaValue('=MINUS("#N/A",#NULL!)'), "#VALUE!");
    assert.equal(valueBelow(ERRORS, "=A5+1"), "#VALUE!");
    assert.equal(valueBelow(ERRORS, "=A5-#NULL!"), "#VALUE!");
    assert.equal(valueBelow(ERRORS, '=A5&"x"'), "#N/Ax");
    assert.equal(valueBelow(ERRORS, '=A5="#N/A"'), true);
    assert.equal(valueBelow(ERRORS, "=MINUS(A5,1)"), "#VALUE!");
    assert.equal(valueBelow(ERRORS, "=A6+1"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=A6-#NULL!"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=A3+A6*NA()"), "#DIV/0!");
    assert.equal(valueBelow(ERRORS, "=MINUS(A6,1)"), "#DIV/0!");
  });

  it("answers an error inside the right operand when the left one has none", () => {
    assert.equal(formulaValue("=1/(0+NA())"), "#N/A");
    assert.equal(formulaValue("=2^NA()/0"), "#N/A");
    assert.equal(valueBelow(ERRORS, "=A3+A2*A1"), "#N/A");
  });

  it("leaves an expression without an error as it was", () => {
    assert.equal(valueBelow(ERRORS, "=A3*2+1"), 11);
    assert.equal(formulaValue('=(1+2)*3&"x"'), "9x");
  });
});

// A small model of Excel's arithmetic over values and errors: the left operand's error, then the
// right's, then the operator's own.
type Model = number | string | { error: string };
type Node = { text: string; value: Model } | { operator: string; left: Node; right: Node };
const LEAVES: [string, Model][] = [
  ["0", 0],
  ["2", 2],
  ["A1", { error: "#DIV/0!" }],
  ["A2", { error: "#N/A" }],
  ["A3", 5],
  ["NA()", { error: "#N/A" }],
  ["SQRT(-1)", { error: "#NUM!" }],
  ["ABS(A3)", 5],
  ["#REF!", { error: "#REF!" }],
  ['"3"', "3"],
  ['"a"', "a"],
  ['"#N/A"', "#N/A"],
  ['T("#REF!")', "#REF!"],
  ["A5", "#N/A"],
  ["A6", { error: "#DIV/0!" }],
];
const OPERATORS = ["+", "-", "*", "/", "^", "&"];
const PRECEDENCE: Record<string, number> = { "^": 3, "*": 2, "/": 2, "+": 1, "-": 1, "&": 0 };
const isError = (value: Model): value is { error: string } => typeof value === "object";

function asNumber(value: number | string): Model {
  const number = Number(value);
  return typeof value === "number" || (value.trim() !== "" && Number.isFinite(number)) ? number : { error: "#VALUE!" };
}

function applied(operator: string, left: number, right: number): Model {
  if (operator === "/") return right === 0 ? { error: "#DIV/0!" } : left / right;
  if (operator === "^") return left === 0 && right <= 0 ? { error: right === 0 ? "#NUM!" : "#DIV/0!" } : left ** right;
  if (operator === "*") return left * right;
  return operator === "+" ? left + right : left - right;
}

function modelled(node: Node): Model {
  if ("value" in node) return node.value;
  const isJoin = node.operator === "&";
  const left = modelled(node.left);
  const leftRead = isError(left) || isJoin ? left : asNumber(left);
  if (isError(leftRead)) return leftRead;
  const right = modelled(node.right);
  const rightRead = isError(right) || isJoin ? right : asNumber(right);
  if (isError(rightRead)) return rightRead;
  if (isJoin) return `${leftRead}${rightRead}`;
  const result = applied(node.operator, Number(leftRead), Number(rightRead));
  return typeof result === "number" && !Number.isFinite(result) ? { error: "#NUM!" } : result;
}

function generated(random: Random, depth: number): Node {
  if (depth === 0 || random() < 0.3) {
    const [text, value] = pick(random, LEAVES);
    return { text, value };
  }
  return { operator: pick(random, OPERATORS), left: generated(random, depth - 1), right: generated(random, depth - 1) };
}

function written(node: Node, random: Random, outer = -1, onRight = false): string {
  if ("text" in node) return node.text;
  const precedence = PRECEDENCE[node.operator] ?? 0;
  const body = written(node.left, random, precedence) + node.operator + written(node.right, random, precedence, true);
  const bracketed = precedence < outer || (onRight && precedence === outer) || random() < 0.15;
  return bracketed ? `(${body})` : body;
}

const baseSeed = Number(process.env["ERROR_ORDER_SEED"] ?? Date.now() % 1_000_000);
// Seeds that once failed: text on the left of arithmetic, and a power that overflows (#402).
const PINNED_SEEDS = [490747, 956045, 25844];

/** Each generated expression whose model is an error answers that error. */
function checkSeed(seed: number): void {
  const random = seededRandom(seed);
  Array.from({ length: 300 }).forEach(() => {
    const node = generated(random, 3);
    const expected = modelled(node);
    if (!isError(expected)) return;
    const formula = `=${written(node, random)}`;
    assert.equal(valueBelow(ERRORS, formula), expected.error, `seed ${seed}: ${formula}`);
  });
}

describe("generated expressions answer the modelled error", () => {
  it(`for the seeds that once failed`, () => PINNED_SEEDS.forEach(checkSeed));
  it(`for seed ${baseSeed}`, () => checkSeed(baseSeed));
});
