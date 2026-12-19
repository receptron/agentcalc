// RESAMPLE.POLY and DECIMATE against scipy.signal.resample_poly and decimate over the cases
// tests/tools/generate_rate_change_reference.py drew.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

const TOLERANCE = 1e-10;

interface RateChangeCase {
  function: string;
  x: number[];
  [key: string]: unknown;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isRateChangeCase = (value: unknown): value is RateChangeCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string" && "x" in value && isNumberList(value.x);
const recordOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {});

/** An argument as the formula writes it: quoted for a word, TRUE or FALSE for a flag, left out for anything else. */
function argText(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return typeof value === "number" ? String(value) : "";
}

function formulaOf(each: RateChangeCase): string {
  const series = `A1:A${each.x.length}`;
  if (each.function === "RESAMPLE.POLY") return `=RESAMPLE.POLY(${series},${argText(each["up"])},${argText(each["down"])},${argText(each["window"])})`;
  const args = recordOf(each["args"]);
  return `=DECIMATE(${series},${["q", "n", "ftype", "zero_phase"].map((key) => argText(args[key])).join(",")})`;
}

function check(each: RateChangeCase): void {
  const answer: CellValue[][] = spilledBeside(
    formulaOf(each),
    each.x.map((value) => [value]),
  );
  if (typeof each["error"] === "string") return assert.deepEqual(answer, [[each["error"]]]);
  const expected = isNumberList(each["values"]) ? each["values"] : [];
  const scale = Math.max(1, ...expected.map(Math.abs));
  assert.equal(answer.length, expected.length);
  answer.forEach((row, at) => {
    const value = row[0];
    assert.ok(
      typeof value === "number" && Math.abs(value - (expected[at] ?? Number.NaN)) <= TOLERANCE * scale,
      `${at}: ${String(value)} vs ${String(expected[at])}`,
    );
  });
}

const nameOf = (each: RateChangeCase): string => `${formulaOf(each)} over ${each.x.length} values`;

describeReference("RESAMPLE.POLY and DECIMATE against scipy.signal", pandasReference("rate-change-reference.json", isRateChangeCase), nameOf, check);
