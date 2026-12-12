// What the evaluator answers for what is left of a formula (#1637): one string literal is its text, and
// a formula that only starts and ends with a quote (`="a"&FOO&"b"`) answers #NAME? for its unknown name
// instead of its own rewritten text. The generated checks print their seed; rerun with LEFTOVER_EXPRESSION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { leftoverAnswer } from "../../src/engine/leftoverExpression.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { quotedFormula, QUOTED_FORMULA_CELLS, UNKNOWN_NAMES } from "./quotedFormulas.ts";
import { forTrials, pick } from "./seededRandom.ts";

/** The message `leftoverAnswer` throws for `expr`, or undefined when it answers. */
function thrownMessage(expr: string): string | undefined {
  try {
    leftoverAnswer(expr);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("leftoverAnswer", () => {
  it("is the text of one string literal, however it is quoted or spaced", () => {
    assert.equal(leftoverAnswer('"abc"'), "abc");
    assert.equal(leftoverAnswer('  "abc" '), "abc");
    assert.equal(leftoverAnswer('""'), "");
    assert.equal(leftoverAnswer('"a\\"b"'), 'a"b');
    assert.equal(leftoverAnswer("'abc'"), "abc");
    assert.equal(leftoverAnswer('"FOO&\\"x\\""'), 'FOO&"x"');
  });
  it("throws #NAME? for a name between two literals, naming it", () => {
    assert.equal(thrownMessage('"a"&FOO&"b"'), "Unknown name: FOO");
    assert.equal(thrownMessage('"x"&__pow(2)(2)*FOO&"y"'), "Unknown name: FOO");
    assert.equal(thrownMessage('"x"=2*FOO&"y"'), "Unknown name: FOO");
    assert.equal(thrownMessage('""&税率&""'), "Unknown name: 税率");
    assert.equal(thrownMessage("'a'&FOO&'b'"), "Unknown name: FOO");
    assert.equal(thrownMessage('"a\\"" & BAR & "\\"b"'), "Unknown name: BAR");
  });
  it("throws #NAME? for a name with no literal around it", () => {
    assert.equal(thrownMessage("1+FOO"), "Unknown name: FOO");
    assert.equal(thrownMessage("__pow(2)(3)"), "Unknown name: __pow");
  });
  it("leaves anything else as it is: no literal alone, no name", () => {
    assert.equal(leftoverAnswer('"a" "b"'), '"a" "b"');
    assert.equal(leftoverAnswer("1 2"), "1 2");
    assert.equal(leftoverAnswer(""), "");
    assert.equal(leftoverAnswer("   "), "   ");
  });
  it("reads an unclosed literal as no literal", () => {
    assert.equal(leftoverAnswer('"abc'), '"abc');
    assert.equal(leftoverAnswer('"abc" + "'), '"abc" + "');
  });
});

/** The answer and every error message of `formula` in A1, beside the cells the generated formulas read. */
function calculated(formula: string): { value: unknown; messages: string[] } {
  const row = QUOTED_FORMULA_CELLS.map((cell, column) => (column === 0 ? { v: formula } : cell));
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [row] });
  return { value: sheet.data[0]?.[0], messages: sheet.errors.map((error) => error.error) };
}

describe("a formula starting and ending with quoted text", () => {
  it("answers #NAME? for an unknown name, as in Excel", () => {
    ['="a"&FOO&"b"', '="x"&2^2*FOO&"y"', '="x"=2*FOO&"y"', '="a" & FOO & "b"', '=""&FOO&""', '="a"&TEXT(1,"0")&FOO&"b"', '="a"&-FOO&"b"'].forEach((formula) =>
      assert.deepEqual(calculated(formula), { value: "#NAME?", messages: ["Unknown name: FOO"] }, formula),
    );
  });
  it("still answers its text when there is no unknown name", () => {
    assert.equal(calculated('="a"&"b"').value, "ab");
    assert.equal(calculated('="say ""hi"""').value, 'say "hi"');
    assert.equal(calculated('="a"&B1&"b"').value, "a5b");
    assert.equal(calculated('="x"&2^2&"y"').value, "x4y");
    assert.equal(calculated('="a"&TEXT(1,"0")&"b"').value, "a1b");
  });
});

const seed = Number(process.env["LEFTOVER_EXPRESSION_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const ENGINE_NAMES = /__pow|__text|__cut/u;

describe(`generated formulas around quoted text (seed ${seed}; rerun with LEFTOVER_EXPRESSION_SEED=${seed})`, () => {
  it("answer #NAME? whenever an unknown name is written, never showing an engine name", () => {
    forTrials(seed, TRIALS, (random) => {
      const formula = quotedFormula(random, pick(random, UNKNOWN_NAMES));
      const { value, messages } = calculated(formula);
      assert.equal(value, "#NAME?", formula);
      assert.ok(!messages.some((message) => ENGINE_NAMES.test(message)), `${formula}: ${messages.join("; ")}`);
    });
  });
  it("answer without an error, and never #NAME?, when no unknown name is written", () => {
    forTrials(seed, TRIALS, (random) => {
      const formula = quotedFormula(random, undefined);
      const { value, messages } = calculated(formula);
      assert.deepEqual(messages, [], formula);
      assert.notEqual(value, "#NAME?", formula);
      assert.ok(!ENGINE_NAMES.test(String(value)), `${formula}: ${String(value)}`);
    });
  });
});
