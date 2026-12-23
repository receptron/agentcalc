// SPECTROGRAM, DWT, IDWT, WAVEDEC and WAVEREC against scipy.signal.spectrogram and PyWavelets over the cases
// tests/tools/generate_time_frequency_reference.py drew, each answer within 1e-10 of the largest magnitude in its
// column; and the wavelet filters against pywt's own four.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CellValue } from "../../src/engine/types.ts";
import { WAVELET_NAMES } from "../../src/engine/functions/wavelet-filters.ts";
import { unwrapped } from "../../src/engine/functions/phase-unwrap-math.ts";
import { waveletFilters } from "../../src/engine/functions/wavelet-math.ts";
import { complexOf } from "./complexAnswer.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";
import { expectColumnsWithin, isFunctionCase, numbers, recordOf, spillBeside, type FunctionCase } from "./signalReference.ts";

const TOLERANCE = 1e-10;
const FIXTURE = "time-frequency-reference.json";

const lists = (value: unknown): number[][] => (Array.isArray(value) ? value.map(numbers) : []);

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const columnLetter = (index: number): string =>
  index < LETTERS.length ? (LETTERS[index] ?? "") : `${LETTERS[Math.floor(index / LETTERS.length) - 1] ?? ""}${LETTERS[index % LETTERS.length] ?? ""}`;

const range = (from: number, to: number, length: number): string => `${columnLetter(from)}1:${columnLetter(to)}${Math.max(1, length)}`;
const argText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "number") return String(value);
  throw new Error(`a case argument is not text or a number: ${JSON.stringify(value)}`);
};

/** Each column of `answer` within TOLERANCE of the largest magnitude in the expected column. */
function assertColumns(answer: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[]): void {
  assert.equal(answer.length, expected[0]?.length ?? 0, JSON.stringify(answer.slice(0, 3)));
  assert.ok(
    answer.every((row) => row.length === expected.length),
    `every row ${expected.length} wide`,
  );
  expectColumnsWithin(answer, expected, TOLERANCE);
}

/** The grid: a blank corner, the times along the first row, the frequencies down the first column. */
function checkSpectrogram(each: FunctionCase): void {
  const x = numbers(each["x"]);
  const args = recordOf(each["args"]);
  const written = ["fs", "nperseg", "noverlap", "window", "detrend", "scaling"].map((key) => `,${argText(args[key])}`).join("");
  const mode = typeof each["mode"] === "string" ? `,"${each["mode"]}"` : "";
  const [header = [], ...body] = spillBeside(`=SPECTROGRAM(${range(0, 0, x.length)}${written}${mode})`, [x]);
  assert.equal(header[0], "");
  const width = numbers(each["times"]).length + 1;
  assert.ok(
    [header, ...body].every((row) => row.length === width),
    `every row ${width} wide`,
  );
  assertColumns(
    [header.slice(1)],
    numbers(each["times"]).map((time) => [time]),
  );
  if (each["mode"] === "complex") return checkComplexBody(body, each);
  assertColumns(body, [numbers(each["frequencies"]), ...timeColumns(lists(each["power"] ?? each["values"]))]);
}

/** scipy's grid (frequency rows, time columns) as one list per time. */
const timeColumns = (grid: readonly number[][]): number[][] => grid[0]?.map((_, t) => grid.map((row) => row[t] ?? Number.NaN)) ?? [];

/** Mode "complex": each body cell complex text, its real and imaginary parts checked as columns of their own. */
function checkComplexBody(body: readonly (readonly CellValue[])[], each: FunctionCase): void {
  const parts = body.map((row) => row.slice(1).map((cell) => complexOf(cell)));
  assertColumns(
    body.map((row) => [row[0] ?? ""]),
    [numbers(each["frequencies"])],
  );
  assertColumns(
    parts.map((row) => row.map((part) => part.re)),
    timeColumns(lists(each["re"])),
  );
  assertColumns(
    parts.map((row) => row.map((part) => part.im)),
    timeColumns(lists(each["im"])),
  );
}

function checkWavelet(each: FunctionCase): void {
  const name = `"${String(each["wavelet"])}"`;
  if (each.function === "DWT") {
    const x = numbers(each["x"]);
    return assertColumns(spillBeside(`=DWT(${range(0, 0, x.length)},${name})`, [x]), [numbers(each["approximation"]), numbers(each["detail"])]);
  }
  if (each.function === "IDWT") {
    const [a, d] = [numbers(each["approximation"]), numbers(each["detail"])];
    const answer = spillBeside(`=IDWT(${range(0, 0, a.length)},${range(1, 1, d.length)},${name})`, [a, d]);
    if (typeof each["error"] === "string") return assert.deepEqual(answer, [[each["error"]]]);
    return assertColumns(answer, [numbers(each["values"])]);
  }
  const arrays = lists(each["arrays"]);
  if (each.function === "WAVEREC") {
    const longest = Math.max(...arrays.map((array) => array.length));
    const answer = spillBeside(`=WAVEREC(${range(0, arrays.length - 1, longest)},${name})`, arrays);
    return assertColumns(answer, [numbers(each["values"])]);
  }
  const x = numbers(each["x"]);
  const level = each["level"];
  const levelArgument = typeof level === "number" ? `,${level}` : "";
  const answer = spillBeside(`=WAVEDEC(${range(0, 0, x.length)},${name}${levelArgument})`, [x]);
  arrays.forEach((array, c) =>
    assertColumns(
      answer.slice(0, array.length).map((row) => [row[c] ?? ""]),
      [array],
    ),
  );
  arrays.forEach((array, c) =>
    assert.ok(
      answer.slice(array.length).every((row) => (row[c] ?? "") === ""),
      `padding below column ${c}`,
    ),
  );
  assert.ok(
    answer.every((row) => row.length === arrays.length),
    `every row ${arrays.length} wide`,
  );
}

const check = (each: FunctionCase): void => (each.function === "SPECTROGRAM" ? checkSpectrogram(each) : checkWavelet(each));

const nameOf = (each: FunctionCase): string => {
  const lengths = ["x", "approximation"].filter((key) => Array.isArray(each[key])).map((key) => `${key} ${numbers(each[key]).length}`);
  const rest = ["mode", "args", "wavelet", "level", "error"].filter((key) => key in each).map((key) => `${key} ${JSON.stringify(each[key])}`);
  return `${each.function} ${[...lengths, ...rest].join(", ")}`;
};

describeReference("Time-frequency analysis against scipy.signal and PyWavelets", pandasReference(FIXTURE, isFunctionCase), nameOf, check);

describe("wavelet filters against pywt's four", () => {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
  const filters = recordOf(recordOf(parsed)["filters"]);
  it("knows every wavelet the fixture lists, and no other", () => assert.deepEqual(Object.keys(filters), [...WAVELET_NAMES]));
  WAVELET_NAMES.forEach((name) => {
    it(`builds ${name}'s four filters exactly as pywt does`, () => {
      const expected = recordOf(filters[name]);
      const built = waveletFilters(name);
      assert.deepEqual(
        [built.decLow, built.decHigh, built.recLow, built.recHigh],
        ["dec_lo", "dec_hi", "rec_lo", "rec_hi"].map((key) => numbers(expected[key])),
      );
    });
  });
});

describe("phase unwrapping against numpy.unwrap", () => {
  const parsed: unknown = JSON.parse(readFileSync(new URL(`./fixtures/${FIXTURE}`, import.meta.url), "utf8"));
  const unwraps = recordOf(parsed)["unwraps"];
  const cases = Array.isArray(unwraps) ? unwraps.map(recordOf) : [];
  it("has the fixture's cases", () => assert.ok(cases.length > 0));
  cases.forEach((each, index) => {
    const phases = numbers(each["phases"]);
    it(`case ${index}: ${phases.length} phases, numpy's answer to the last bit`, () => assert.deepEqual(unwrapped(phases), numbers(each["unwrapped"])));
  });
});
