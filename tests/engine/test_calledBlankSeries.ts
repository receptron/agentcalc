// A time series and LINEST's known and new x and y read a blank cell of a call's table as a reference's blank
// cell, #VALUE!, not 0 (#477).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const SERIES_LENGTH = 5;
const STORED = [3, 5, 4, 9, 8];

/** Sheet S's column A, with `blankAt` left empty (none when outside the series). */
const seriesSheet = (blankAt: number): SheetData => ({
  name: "S",
  data: STORED.map((value, row) => [{ v: row === blankAt ? null : value }]),
});

const SERIES_READERS = [
  "AUTOCORREL(%s,1)",
  "EMA(%s,0.5)",
  "DECOMPOSE(%s,2)",
  "DIFF(%s)",
  "OUTLIERS(%s)",
  "LOWESS({1;2;3;4;5},%s)",
  "LINEST(%s)",
  "LOGEST(%s)",
  "TREND(%s)",
  "GROWTH(%s)",
  "LINEST({1;2;3;4;5},%s)",
  "TREND({1;2;3;4;5},,%s)",
];

const REFERENCE = `S!A1:A${SERIES_LENGTH}`;
const CALLS = [`TAKE(${REFERENCE},${SERIES_LENGTH})`, `DROP(${REFERENCE},0)`, `TAKE(${REFERENCE},-${SERIES_LENGTH})`];

const written = (template: string, arg: string): string => `=INDEX(${template.replace("%s", arg)},1,1)`;

describe("a blank cell of a call's table read by a series or LINEST", () => {
  it("answers as the reference itself, wherever the blank stands or with none", () => {
    const blanks = [...STORED.keys(), SERIES_LENGTH];
    blanks.forEach((blankAt) => {
      const sheets = [seriesSheet(blankAt)];
      SERIES_READERS.forEach((template) => {
        const [expected] = valuesOn(sheets, [written(template, REFERENCE)]);
        const called = valuesOn(
          sheets,
          CALLS.map((call) => written(template, call)),
        );
        assert.deepEqual(
          called,
          CALLS.map(() => expected),
          `${template} with A${blankAt + 1} empty`,
        );
      });
    });
  });

  it("is #VALUE! where it was 0", () => {
    const sheets = [seriesSheet(0)];
    const formulas = [
      "=AUTOCORREL(TAKE(S!A1:A3,3),1)",
      "=LINEST(TAKE(S!A1:A2,2))",
      "=INDEX(EMA(DROP(S!A1:A4,0),0.5),1)",
      "=INDEX(LINEST(S!A2:A4,SORT(S!A1:A3)),1)",
    ];
    assert.deepEqual(
      valuesOn(sheets, formulas),
      formulas.map(() => "#VALUE!"),
    );
  });
});
