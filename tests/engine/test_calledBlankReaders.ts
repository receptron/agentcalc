// Every function reads a TAKE or DROP slice that ISREF calls a reference as the range it names, so a reader that
// skips or pairs out a blank cell skips the slice's blank too (#532), and one that reads a blank as blank keeps it
// (#540); a slice ISREF does not call a reference is read as the values it answers, a blank as 0.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const STORED = [5, 0, 7, 9];

/** Sheet S's column A, with `blankAt` left empty (none when outside the column). */
const columnSheet = (blankAt: number): SheetData => ({
  name: "S",
  data: STORED.map((value, row) => [{ v: row === blankAt ? null : value }]),
});

const READERS = [
  "SLOPE(%s,{1;2;3;4})",
  "CORREL({1;2;3;4},%s)",
  "COVARIANCE.S(%s,%s)",
  "REGRESSION.SCORE(%s,{1;2;3;4})",
  'TEXTJOIN(",",FALSE,MANNKENDALL.TEST(%s))',
  'TEXTJOIN(",",FALSE,ARIMA(%s,{1,0,0}))',
  "FORECAST.ETS(5,%s,{1;2;3;4})",
  "INDEX(FFT(%s),1,1)",
  "INDEX(FILLNA(%s,99),1)",
  "INDEX(CUMCOUNT(%s),2)",
  "SHAPIRO.TEST(%s)",
  "COUNT(%s)",
  "COUNTBLANK(%s)",
];

const REFERENCE = "S!A1:A4";
const SLICES = ["TAKE(S!A1:A4,4)", "DROP(S!A1:A4,0)", "TAKE(S!A1:A4,-4)", "TAKE(S!A1:A6,2+2)", "DROP(S!A1:A5,-1)", "TAKE(S!A1:B4,,1)"];

const written = (template: string, arg: string): string => `=${template.replaceAll("%s", arg)}`;

describe("a blank cell of a TAKE or DROP reference slice", () => {
  it("answers as the reference itself, wherever the blank stands or with none", () => {
    [...STORED.keys(), STORED.length].forEach((blankAt) => {
      const sheets = [columnSheet(blankAt)];
      READERS.forEach((template) => {
        const [expected] = valuesOn(sheets, [written(template, REFERENCE)]);
        const sliced = valuesOn(
          sheets,
          SLICES.map((slice) => written(template, slice)),
        );
        assert.deepEqual(
          sliced,
          SLICES.map(() => expected),
          `${template} with A${blankAt + 1} empty`,
        );
      });
    });
  });

  it("is skipped where the range's blank is: as SLOPE and CORREL pair it out", () => {
    const sheets = [columnSheet(0)];
    const pairs = [
      ["=SLOPE(TAKE(S!A1:A4,4),{1;2;3;4})", "=SLOPE(S!A2:A4,{2;3;4})"],
      ["=CORREL(TAKE(S!A1:A4,4),{1;2;3;4})", "=CORREL(S!A2:A4,{2;3;4})"],
    ];
    pairs.forEach(([sliced = "", skipped = ""]) => assert.deepEqual(valuesOn(sheets, [sliced]), valuesOn(sheets, [skipped]), sliced));
  });

  it("is read as 0 where ISREF does not call the slice a reference", () => {
    const sheets = [columnSheet(0)];
    const drawn = valuesOn(sheets, [
      "=ISREF(TAKE(S!A1:A4,RANDBETWEEN(4,4)))",
      "=SLOPE(TAKE(S!A1:A4,RANDBETWEEN(4,4)),{1;2;3;4})",
      "=INDEX(FILLNA(TAKE(S!A1:A4,RANDBETWEEN(4,4)),99),1)",
    ]);
    const values = valuesOn(sheets, ["=ISREF({0;0;7;9})", "=SLOPE({0;0;7;9},{1;2;3;4})", "=INDEX(FILLNA({0;0;7;9},99),1)"]);
    assert.deepEqual(drawn, values);
  });
});
