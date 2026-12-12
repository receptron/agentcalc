// A formula Excel cannot read is #ERROR!, never the evaluator's rewritten text: text beside another operand
// with no operator, a comparison split by a space, a bracket or quote left open. The same formula unbroken
// reads as before. Generated; rerun with UNREADABLE_FORMULA_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { quotedFormula, QUOTED_FORMULA_CELLS } from "./quotedFormulas.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const seed = Number(process.env["UNREADABLE_FORMULA_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const REFUSAL = /Excel cannot read this formula/u;
const TEXTS = ['"x"', '""', '"a b"', '"q""r"'];
const SPLIT_COMPARISONS = ["< >", "> =", "<  =", "< \n>"];

/** Nothing or a space between two operands; a space where two quotes would meet, as `"a""b"` is one literal. */
const gap = (random: Random, left: string, right: string): string => (left.endsWith('"') && right.startsWith('"') ? " " : pick(random, ["", " "]));

/** Ways to break a readable body so Excel cannot read it. */
const BREAKS: readonly ((random: Random, body: string) => string)[] = [
  (random, body) => {
    const text = pick(random, TEXTS);
    return `${body}${gap(random, body, text)}${text}`;
  },
  // The body in brackets, as a sign it may start with would make `"x" -1` a subtraction.
  (random, body) => `${pick(random, TEXTS)}${pick(random, ["", " "])}(${body})`,
  (random, body) => `${body}${pick(random, SPLIT_COMPARISONS)}${pick(random, TEXTS)}`,
  (_random, body) => `(${body}`,
  (_random, body) => `SUM(${body}`,
  (_random, body) => `${body}&"open`,
  (_random, body) => `${body})`,
];

/** The answer and error messages of `formula` in A1, beside the cells the generated formulas read. */
function calculated(formula: string): { value: unknown; messages: string[] } {
  const row = QUOTED_FORMULA_CELLS.map((cell, column) => (column === 0 ? { v: formula } : cell));
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data: [row] });
  return { value: sheet.data[0]?.[0], messages: sheet.errors.map((error) => error.error) };
}

describe(`generated formulas Excel cannot read (seed ${seed}; rerun with UNREADABLE_FORMULA_SEED=${seed})`, () => {
  it("are #ERROR!, refused as unreadable, where the formula unbroken is not refused", () => {
    forTrials(seed, TRIALS, (random) => {
      const body = quotedFormula(random, undefined).slice(1);
      const broken = `=${pick(random, BREAKS)(random, body)}`;
      const whole = calculated(`=${body}`);
      assert.ok(!whole.messages.some((message) => REFUSAL.test(message)), `=${body}: ${whole.messages.join("; ")}`);
      const { value, messages } = calculated(broken);
      assert.equal(value, "#ERROR!", broken);
      assert.match(messages.join("|"), REFUSAL, broken);
    });
  });
});
