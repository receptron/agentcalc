// PERIODOGRAM, WELCH, CSD, SPECTROGRAM and DETREND of series near 1e180 and 1e200 against scipy.signal over the
// cases tests/tools/generate_detrend_large_reference.py drew: the constant detrend takes numpy's mean to the
// last bit, so a level series answers scipy's zeros, and where scipy's own power overflows the answer is #NUM!.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue } from "../../src/engine/types.ts";
import { complexOf } from "./complexAnswer.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

interface DetrendCase {
  function: string;
  x: number[];
  [key: string]: unknown;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isDetrendCase = (value: unknown): value is DetrendCase =>
  typeof value === "object" && value !== null && "function" in value && typeof value.function === "string" && "x" in value && isNumberList(value.x);
/** A fixture list; JSON writes scipy's inf and nan as null, which reads back as NaN. */
const listOf = (value: unknown): number[] => (Array.isArray(value) ? value.map((item) => (typeof item === "number" ? item : Number.NaN)) : []);
const gridOf = (value: unknown): number[][] => (Array.isArray(value) ? value.map(listOf) : []);
const recordOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value)) : {});

function segmentArgs(each: DetrendCase): string {
  const args = recordOf(each["args"]);
  return `,1,${String(args["nperseg"])},${String(args["noverlap"])},"${String(args["window"])}","${String(args["detrend"])}"`;
}

function formulaOf(each: DetrendCase): string {
  const series = `A1:A${each.x.length}`;
  if (each.function === "PERIODOGRAM") return `=PERIODOGRAM(${series},1,"density","${String(each["detrend"])}")`;
  if (each.function === "DETREND") return `=DETREND(${series},"${String(each["detrend"])}")`;
  if (each.function === "CSD") return `=CSD(${series},B1:B${each.x.length}${segmentArgs(each)})`;
  return `=${each.function}(${series}${segmentArgs(each)})`;
}

/** The answer's numbers in scipy's order: [frequency, value] rows, CSD's value split into re and im, and the
 *  spectrogram's grid as its body less the frequency column. */
function answerColumns(each: DetrendCase, answer: CellValue[][]): CellValue[][] {
  if (each.function === "DETREND") return [answer.map((row) => row[0] ?? "")];
  if (each.function === "SPECTROGRAM") return answer.slice(1).map((row) => row.slice(1));
  const second = answer.map((row) => row[1] ?? "");
  if (each.function !== "CSD") return [answer.map((row) => row[0] ?? ""), second];
  const parts = second.map((cell) => complexOf(cell));
  return [answer.map((row) => row[0] ?? ""), parts.map((part) => part.re), parts.map((part) => part.im)];
}

function expectedColumns(each: DetrendCase): number[][] {
  if (each.function === "DETREND") return [listOf(each["values"])];
  if (each.function === "SPECTROGRAM") return gridOf(each["grid"]);
  const frequencies = listOf(each["frequencies"]);
  return each.function === "CSD" ? [frequencies, listOf(each["re"]), listOf(each["im"])] : [frequencies, listOf(each["values"])];
}

function check(each: DetrendCase): void {
  const answer = spilledBeside(
    formulaOf(each),
    each.x.map((value) => [value, value]),
  );
  const expected = expectedColumns(each);
  if (expected.flat().some((value) => !Number.isFinite(value))) return assert.deepEqual(answer, [["#NUM!"]]);
  assert.deepEqual(answerColumns(each, answer), expected);
}

const nameOf = (each: DetrendCase): string => `${each.function} of ${each.x.length} values from ${each.x[0] ?? Number.NaN}`;

describeReference("The constant detrend of large series against scipy.signal", pandasReference("detrend-large-reference.json", isDetrendCase), nameOf, check);

const NEAR_LARGEST = 1.7e308;
const LEVEL_LENGTH = 16;

describe("the constant detrend where np.mean's own sum overflows", () => {
  const level = Array.from({ length: LEVEL_LENGTH }, () => [NEAR_LARGEST]);
  it("takes the mean of the values brought near 1 instead, so a level series detrends to zeros (scipy answers nan)", () => {
    assert.deepEqual(
      spilledBeside('=DETREND(A1:A16,"constant")', level).flat(),
      level.map(() => 0),
    );
  });
  it("so its periodogram is zeros, not #NUM!", () => {
    const powers = spilledBeside("=PERIODOGRAM(A1:A16)", level).map((row) => row[1]);
    assert.deepEqual(
      powers,
      powers.map(() => 0),
    );
    assert.equal(powers.length, LEVEL_LENGTH / 2 + 1);
  });
});
