// WELCH, CSD, COHERENCE, RFFT, FFTFREQ, RFFTFREQ, HILBERT and CORRELATE against scipy.signal and numpy.fft
// over the cases tests/tools/generate_spectral_reference.py drew, each answer within 1e-10 of the largest
// magnitude in its answer (frequencies within 1e-10 of their own size).

import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { complexOf } from "./complexAnswer.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

const TOLERANCE = 1e-10;

interface SpectralCase {
  function: string;
  [key: string]: unknown;
}

const isSpectralCase = (value: unknown): value is SpectralCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string";
const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : []);
const recordOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {});

/** The formula's spill beside `columns` written down from A1, each a column of its own. */
function spillBeside(formula: string, columns: readonly (readonly StoredCellValue[])[]): CellValue[][] {
  const height = Math.max(1, ...columns.map((column) => column.length));
  return spilledBeside(
    formula,
    Array.from({ length: height }, (_, r) => columns.map((column) => column[r] ?? "")),
  );
}

const range = (column: string, length: number): string => `${column}1:${column}${length}`;
const argText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new Error(`a spectral case argument is not text, a number or a boolean: ${JSON.stringify(value)}`);
};

/** fs … scaling as written after the series, left out where the case leaves them out. */
function segmentArgs(args: Record<string, unknown>, withScaling: boolean): string {
  const keys = ["fs", "nperseg", "noverlap", "window", "detrend", ...(withScaling ? ["scaling"] : [])];
  return keys.map((key) => `,${argText(args[key])}`).join("");
}

function welchAnswer(each: SpectralCase): CellValue[][] {
  const x = numbers(each["x"]);
  const args = recordOf(each["args"]);
  if (each.function === "WELCH") return spillBeside(`=WELCH(${range("A", x.length)}${segmentArgs(args, true)})`, [x]);
  const y = numbers(each["y"]);
  const pair = `${range("A", x.length)},${range("B", y.length)}`;
  return spillBeside(`=${each.function}(${pair}${segmentArgs(args, each.function === "CSD")})`, [x, y]);
}

/** Each column of `answer` within TOLERANCE of the largest magnitude in the expected column. */
function assertColumns(answer: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[]): void {
  assert.equal(answer.length, expected[0]?.length ?? 0, JSON.stringify(answer.slice(0, 3)));
  expected.forEach((column, c) => {
    const largest = Math.max(Number.MIN_VALUE, ...column.map(Math.abs));
    column.forEach((value, r) => {
      const actual = answer[r]?.[c];
      assert.ok(typeof actual === "number" && Math.abs(actual - value) <= TOLERANCE * largest, `row ${r}, column ${c}: ${String(actual)} vs ${value}`);
    });
  });
}

function checkWelch(each: SpectralCase): void {
  const answer = welchAnswer(each);
  if (typeof each["error"] === "string") return assert.deepEqual(answer, [[each["error"]]]);
  const frequencies = numbers(each["frequencies"]);
  if (each.function !== "CSD") return assertColumns(answer, [frequencies, numbers(each["values"])]);
  const parts = answer.map((row) => complexOf(row[1] ?? ""));
  const split = answer.map((row, r) => [row[0] ?? "", parts[r]?.re ?? Number.NaN, parts[r]?.im ?? Number.NaN]);
  assertColumns(split, [frequencies, numbers(each["re"]), numbers(each["im"])]);
}

function checkTransform(each: SpectralCase): void {
  const x = numbers(each["x"]);
  const split = spillBeside(`=${each.function}(${range("A", x.length)}${each.function === "HILBERT" ? ',"analytic"' : ""},TRUE)`, [x]);
  assertColumns(split, [numbers(each["re"]), numbers(each["im"])]);
  if (each.function !== "HILBERT") return;
  assertColumns(spillBeside(`=HILBERT(${range("A", x.length)},"envelope")`, [x]), [numbers(each["envelope"])]);
}

function checkCorrelate(each: SpectralCase): void {
  const [a, b] = [numbers(each["a"]), numbers(each["b"])];
  const answer = spillBeside(`=CORRELATE(${range("A", a.length)},${range("B", b.length)},"${String(each["mode"])}")`, [a, b]);
  assert.deepEqual(
    answer.map((row) => row[0]),
    numbers(each["lags"]),
  );
  assertColumns(
    answer.map((row) => [row[1] ?? ""]),
    [numbers(each["values"])],
  );
}

function check(each: SpectralCase): void {
  if (["WELCH", "CSD", "COHERENCE"].includes(each.function)) return checkWelch(each);
  if (each.function === "RFFT" || each.function === "HILBERT") return checkTransform(each);
  if (each.function === "CORRELATE") return checkCorrelate(each);
  assertColumns(spillBeside(`=${each.function}(${String(each["n"])},${String(each["d"])})`, [[0]]), [numbers(each["values"])]);
}

const nameOf = (each: SpectralCase): string => {
  const lengths = ["x", "y", "a", "b"].filter((key) => Array.isArray(each[key])).map((key) => `${key} ${numbers(each[key]).length}`);
  const rest = ["args", "mode", "n", "d", "error", "scipy_lags_disagree"].filter((key) => key in each).map((key) => `${key} ${JSON.stringify(each[key])}`);
  return `${each.function} ${[...lengths, ...rest].join(", ")}`;
};

describeReference("Spectral analysis against scipy.signal and numpy.fft", pandasReference("spectral-reference.json", isSpectralCase), nameOf, check);
