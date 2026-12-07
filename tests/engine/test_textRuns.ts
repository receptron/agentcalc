// CONCAT and TEXTJOIN over runs: a range's kept texts and counts of blank cells. Over generated sparse
// ranges the runs join exactly as the texts listed one per cell do; over a range of billions of cells a
// join that keeps empty texts is refused past the cap without the texts being listed.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { concatenatedRuns, firstRunError, joinedRuns, sparseTextRuns, type TextRun } from "../../src/engine/functions/textRuns.ts";
import { joinedText } from "../../src/engine/functions/text-delimiters-math.ts";
import { withinTextCap } from "../../src/engine/textLengthCap.ts";
import { CALC_ERROR, NA_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { SparseCells } from "../../src/engine/sparseCells.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { Read } from "../../src/engine/functions/table-args.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SHEET_CELLS = 1_048_576 * 16_384;
const CASES = 500;
const SEED = 676;
const MAX_SIZE = 12;
const LONG_TEXT = "x".repeat(16_384);
const VALUES: CellValue[] = ["a", "", "bc", 1, 2.5, true, LONG_TEXT, NA_ERROR];
const DELIMITERS: string[][] = [[","], [""], [",", ""], ["", ""], [], ["-", "+", ""], [LONG_TEXT]];

const asText = (value: CellValue): Read<string> => (isSpreadsheetErrorValue(value) ? value : String(value));
const cells = (size: number, kept: [number, CellValue][]): SparseCells => ({ size, places: kept.map(([at]) => at), values: kept.map(([, value]) => value) });

/** The texts of the cells one per place, a blank one "": the read the runs stand for. */
const denseTexts = ({ size, places, values }: SparseCells): Read<string>[] =>
  Array.from({ length: size }, (_, at) => {
    const index = places.indexOf(at);
    return index === -1 ? "" : asText(values[index] ?? "");
  });

describe("sparseTextRuns", () => {
  it("keeps each cell's text at its place, the gaps and the tail as blank runs", () =>
    assert.deepEqual(
      sparseTextRuns(
        cells(6, [
          [1, "a"],
          [2, 3],
        ]),
        asText,
      ),
      [{ blanks: 1 }, { texts: ["a"] }, { texts: ["3"] }, { blanks: 3 }],
    ));

  it("a range with no kept cell is one blank run, an empty one no run", () => {
    assert.deepEqual(sparseTextRuns(cells(SHEET_CELLS, []), asText), [{ blanks: SHEET_CELLS }]);
    assert.deepEqual(sparseTextRuns(cells(0, []), asText), []);
  });
});

describe("CONCAT and TEXTJOIN over billions of blank cells", () => {
  const runs: TextRun[] = [{ texts: ["1"] }, { blanks: SHEET_CELLS }, { texts: ["x", "3"] }];

  it("CONCAT joins the kept texts", () => assert.equal(concatenatedRuns(runs), "1x3"));

  it("TEXTJOIN ignoring empty texts joins the kept texts", () => assert.equal(joinedRuns([","], true, runs), "1,x,3"));

  it("TEXTJOIN with empty delimiters only joins the kept texts", () => assert.equal(joinedRuns(["", ""], false, runs), "1x3"));

  it("TEXTJOIN keeping empty texts is past the cap: #CALC!", () => assert.equal(joinedRuns([","], false, runs), CALC_ERROR));

  it("the first error in reading order is found, a blank cell never one", () => {
    assert.equal(firstRunError([{ blanks: SHEET_CELLS }, { texts: ["a", NA_ERROR, CALC_ERROR] }]), NA_ERROR);
    assert.equal(firstRunError(runs), undefined);
  });
});

/** A small sparse range of texts, numbers, logical values, long texts and errors. */
function generatedCells(random: Random): SparseCells {
  const size = Math.floor(random() * (MAX_SIZE + 1));
  const kept = Array.from({ length: size }, (_, at) => at).filter(() => random() < 0.5);
  return cells(
    size,
    kept.map((at) => [at, pick(random, VALUES)]),
  );
}

/** CONCAT and TEXTJOIN of the texts listed one per cell, as the handlers answered before runs. */
function denseAnswers(ranges: SparseCells[], delimiters: string[], ignoreEmpty: boolean): [Read<string>, Read<string>] {
  const texts = ranges.flatMap(denseTexts);
  const failed = texts.find(isSpreadsheetErrorValue);
  if (failed) return [failed, failed];
  const strings = texts.filter((text): text is string => typeof text === "string");
  return [withinTextCap("CONCAT", strings.join("")), joinedText(delimiters, ignoreEmpty, strings)];
}

function runAnswers(ranges: SparseCells[], delimiters: string[], ignoreEmpty: boolean): [Read<string>, Read<string>] {
  const runs = ranges.flatMap((range) => sparseTextRuns(range, asText));
  const failed = firstRunError(runs);
  return failed ? [failed, failed] : [withinTextCap("CONCAT", concatenatedRuns(runs)), joinedRuns(delimiters, ignoreEmpty, runs)];
}

describe("runs over generated sparse ranges", () => {
  it(`join as the texts listed one per cell (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const ranges = [generatedCells(random), generatedCells(random)];
      const [delimiters, ignoreEmpty] = [pick(random, DELIMITERS), random() < 0.5];
      assert.deepEqual(
        runAnswers(ranges, delimiters, ignoreEmpty),
        denseAnswers(ranges, delimiters, ignoreEmpty),
        JSON.stringify({ ranges, delimiters, ignoreEmpty }),
      );
    });
  });
});
