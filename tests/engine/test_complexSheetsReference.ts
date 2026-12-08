// IMLOG, IMTANH and IMCOTH (Google Sheets), and IMCOT that IMCOTH is built on, against Python's cmath (fixtures/complex-sheets-reference.json,
// from tests/tools/generate_complex_sheets_reference.py): z near the origin, at moderate sizes and
// where tanh has nearly reached ±1, and very close to 0, in bases from fractions to large ones.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";

// The answer is written with 15 significant digits, each part rounded on its own.
const RELATIVE_TOLERANCE = 2e-14;

type Pair = [number, number];

interface ReferenceCase {
  z: Pair;
  base: number;
  log: Pair;
  tanh: Pair;
  coth: Pair;
  cot: Pair;
}

const isPair = (value: unknown): value is Pair => Array.isArray(value) && value.length === 2 && value.every((part) => typeof part === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  ["z", "log", "tanh", "coth", "cot"].every((key) => isPair(Reflect.get(value, key))) &&
  typeof Reflect.get(value, "base") === "number";

const cases = referenceCases("complex-sheets-reference.json", isReferenceCase);

/** z as complex text with every digit of both parts. */
const complexText = ([re, im]: Pair): string => `${re}${im < 0 ? "" : "+"}${im}i`;

/** The parts of a formula's complex answer. */
function answerParts(formula: string): Pair {
  const answer = formulaValue(formula);
  const parsed = typeof answer === "string" ? parseComplex(answer, Number) : null;
  assert.ok(parsed, `${formula} answered ${JSON.stringify(answer)}`);
  return [parsed.value.re, parsed.value.im];
}

/** Each part within the tolerance of the larger part of `expected`. */
function assertNear(formula: string, expected: Pair): void {
  const actual = answerParts(formula);
  const scale = Math.max(Math.abs(expected[0]), Math.abs(expected[1]));
  actual.forEach((part, index) =>
    assert.ok(Math.abs(part - expected[index]!) <= RELATIVE_TOLERANCE * scale, `${formula}: ${actual.join(", ")} vs cmath ${expected.join(", ")}`),
  );
}

describe("Google Sheets complex functions against cmath", () => {
  it("IMLOG(z, base) is ln z / ln base", () => {
    cases.forEach(({ z, base, log }) => assertNear(`=IMLOG("${complexText(z)}", ${base})`, log));
  });

  it("IMTANH(z) is tanh z", () => {
    cases.forEach(({ z, tanh }) => assertNear(`=IMTANH("${complexText(z)}")`, tanh));
  });

  it("IMCOTH(z) is coth z", () => {
    cases.forEach(({ z, coth }) => assertNear(`=IMCOTH("${complexText(z)}")`, coth));
  });

  it("IMCOT(z) is cot z", () => {
    cases.forEach(({ z, cot }) => assertNear(`=IMCOT("${complexText(z)}")`, cot));
  });
});
