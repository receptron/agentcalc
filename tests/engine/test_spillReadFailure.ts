// A spilled range reference (`C1#`) to an anchor that answered into no area: #SPILL! when the anchor's
// table could not spill, #REF! for a cell holding no formula (tests/engine/fixtures/spill-reference-blocked-excel.json).
// The generated sheets put an anchor beside a blocker or not; a failure prints the seed, rerun one with
// SPILL_READ_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import "../../src/engine/functions/index.ts";
import { spillReadFailure } from "../../src/engine/spillReadFailure.ts";
import { DIV_ZERO_ERROR, NA_ERROR, REF_ERROR, SPILL_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("a spilled range reference to a blocked anchor, against Excel's recorded answers", () => {
  recordedCases("spill-reference-blocked-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("spillReadFailure", () => {
  it("is #SPILL! for an anchor showing #SPILL!", () => {
    assert.equal(spillReadFailure(SPILL_ERROR), SPILL_ERROR);
  });

  it("is #REF! for any other anchor: a value, a blank, text, another error", () => {
    [5, 0, "", "#SPILL!", true, REF_ERROR, NA_ERROR, DIV_ZERO_ERROR].forEach((value) => assert.equal(spillReadFailure(value), REF_ERROR, String(value)));
  });
});

const GENERATED_SHEETS = 200;
const SEED = Number(process.env["SPILL_READ_SEED"] ?? 906);
const ANCHORS: StoredCellValue[] = ["=SEQUENCE(3)", "=SEQUENCE(2,2)", "={1;2}", "=SEQUENCE(1,3)", "=1+1", "=1/0", '="x"', 7, ""];
// Where a 5 may stand in the way of the anchor's spill, as [row, column]; null for nothing in the way.
const BLOCKERS: ([number, number] | null)[] = [null, null, [1, 0], [0, 1], [1, 1], [2, 0]];
const READERS = ["A1#", "INDEX(A1#,1)", "SUM(A1#)", "ROWS(A1#)", "ISREF(A1#)", "ERROR.TYPE(A1#)", "ANCHORARRAY(A1)", "IFERROR(A1#,-1)", "COUNT(A1#)"];
const READER_COLUMN = 4;
// Rows each formula has to itself, room for the anchor and for a reader spilling down.
const READER_ROWS = 4;

/** The anchor's shown value and what each formula answers, the anchor in A1 and a 5 at `blocker`. */
function calculated(anchor: StoredCellValue, blocker: [number, number] | null, formulas: string[]): { anchor: CellValue; answers: CellValue[] } {
  const data = Array.from({ length: (formulas.length + 1) * READER_ROWS }, () =>
    Array.from({ length: READER_COLUMN + 1 }, (): { v: StoredCellValue } => ({ v: "" })),
  );
  const put = (row: number, col: number, value: StoredCellValue): void => {
    const cell = data[row]?.[col];
    if (cell) cell.v = value;
  };
  put(0, 0, anchor);
  if (blocker !== null) put(blocker[0], blocker[1], 5);
  formulas.forEach((formula, index) => put(index * READER_ROWS, READER_COLUMN, formula));
  const sheet = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data ?? [];
  return { anchor: sheet[0]?.[0] ?? "", answers: formulas.map((_, index) => sheet[index * READER_ROWS]?.[READER_COLUMN] ?? "") };
}

const isFormula = (value: CellValue): boolean => typeof value === "string" && value.startsWith("=");

describe("generated spilled range references", () => {
  it("read as #SPILL! when the anchor is blocked, as #REF! when it holds no formula", () => {
    const random = seededRandom(SEED);
    Array.from({ length: GENERATED_SHEETS }, () => ({ anchor: pick(random, ANCHORS), blocker: pick(random, BLOCKERS), reader: pick(random, READERS) })).forEach(
      ({ anchor, blocker, reader }) => {
        const blocked = calculated(anchor, blocker, []).anchor === SPILL_ERROR.code;
        if (!blocked && isFormula(anchor)) return;
        const error = blocked ? "#SPILL!" : "#REF!";
        const written = reader.replace("ANCHORARRAY(A1)", error).replace("A1#", error);
        const { answers } = calculated(anchor, blocker, [`=${reader}`, `=${written}`]);
        assert.equal(
          answers[0],
          answers[1],
          `seed ${SEED}: =${reader} with A1 ${JSON.stringify(anchor)}, blocker ${JSON.stringify(blocker)}, against =${written}`,
        );
      },
    );
  });
});
