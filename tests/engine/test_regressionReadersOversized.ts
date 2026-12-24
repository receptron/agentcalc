// The regression and econometrics readers keep a reference too large to lay out as its size (or, for the econometric
// columns, its stored cells) instead of laying it out, which threw: OLS, LINEST and the rest of the fits answered
// #ERROR! on S!A1:XFD262144. Each check before the cells keeps its answer; where the cells would be read as numbers the
// answer is #NUM!, the layout cap, except that an econometric column still answers its first error cell (#450).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { oversizedXError, regressionData } from "../../src/engine/functions/linest-math.ts";
import { withoutHeader, withoutHeaderSize } from "../../src/engine/functions/ols-math.ts";
import { firstErrorPast } from "../../src/engine/functions/oversizedBlock.ts";
import { firstErrorCell, isTooLargeToLayOut } from "../../src/engine/functions/completeRows.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, REF_ERROR, VALUE_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, SourceCell, StoredCellValue } from "../../src/engine/types.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";

const HUGE = "S!A1:XFD262144";
const EMPTY_SHEET: SheetData = { name: "S", data: [] };
// The fewest rows of a sheet's full width that are too large to lay out, and that width.
const WIDTH = 16384;
const TALL = 8193;
// Generated cases per property, and the largest side of a generated table.
const CASES = 400;
const SIDE = 5;

type Placed = readonly [number, number, StoredCellValue];

const MULBERRY_STEP = 0x6d2b79f5;
const UINT32_RANGE = 4294967296;

const answerOn = (sheets: SheetData[], formula: string): CellValue => valuesOn(sheets, [formula])[0] ?? "";
const onEmpty = (formula: string): CellValue => answerOn([EMPTY_SHEET], formula.replaceAll("@", HUGE));

/** A sheet named `name` whose cell at each `[row, column]` holds its value; the rest blank. */
function sheetOf(name: string, cells: readonly Placed[]): SheetData {
  const rows = Math.max(0, ...cells.map(([row]) => row + 1));
  const data: SourceCell[][] = Array.from({ length: rows }, () => []);
  cells.forEach(([row, column, value]) => {
    const line = data[row] ?? [];
    line[column] = value;
  });
  return { name, data: data.map((line) => Array.from({ length: line.length }, (_, column) => line[column] ?? null)) };
}

/** y down column A, 1, 2, 3, … over `TALL` rows, under a header "y" when `header`, then `extra` cells. */
const tallSheet = (header: boolean, extra: readonly Placed[] = []): SheetData =>
  sheetOf("T", [...Array.from({ length: TALL }, (_, row): Placed => [row, 0, header && row === 0 ? "y" : row + 1]), ...extra]);

describe("the fits on a reference too large to lay out, on an empty sheet (#450)", () => {
  it("answers what the review settled for the issue's formulas", () => {
    const expected: [string, string][] = [
      ["=OLS({1;2;3},@)", REF_ERROR.code],
      ["=OLS(@,{1;2;3})", NUM_ERROR.code],
      ["=LOGIT.PREDICT({0;1},@)", REF_ERROR.code],
      ["=TREATMENT.EFFECT({1;2;3},@,{1;2;3})", NA_ERROR.code],
      ["=TREATMENT.EFFECT({1;2;3},{0;1;0},@)", REF_ERROR.code],
      ["=PROPENSITY({0;1},@)", REF_ERROR.code],
      ["=DID(@,1,1)", VALUE_ERROR.code],
      ["=DID({1;2},@,1)", NA_ERROR.code],
      ["=PANELOLS(@,{1;2},{1;2},{1;2})", VALUE_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });

  it("answers known_x's shape before its cells, and known_y's cells as the layout cap, in the fits through gridRead", () => {
    const fits = ["LINEST", "LOGEST", "TREND", "GROWTH", "OLS.RESID", "OLS.INFLUENCE", "OLS.PREDICT", "RLM", "GLM", "LOGIT"];
    const more = ["POISSON.REG", "RESET.TEST", "WHITE.TEST", "BREUSCHPAGAN.TEST", "LOGIT.PREDICT"];
    [...fits, ...more].forEach((name) => {
      assert.deepEqual(onEmpty(`=${name}({1;2;3},@)`), REF_ERROR.code, name);
      assert.deepEqual(onEmpty(`=${name}(@,{1;2;3})`), NUM_ERROR.code, name);
    });
  });

  it("reads the fits that take more arguments, and VIF, the same way", () => {
    const fits: [string, string][] = [
      ["QUANTREG", ",0.5"],
      ["LASSO", ",0.1"],
      ["RIDGE", ",1"],
      ["ELASTICNET", ",0.1,0.5"],
      ["CURVEFIT", ',"exp"'],
    ];
    fits.forEach(([name, rest]) => {
      assert.deepEqual(onEmpty(`=${name}({1;2;3},@${rest})`), REF_ERROR.code, name);
      assert.deepEqual(onEmpty(`=${name}(@,{1;2;3}${rest})`), NUM_ERROR.code, name);
    });
    assert.deepEqual(onEmpty("=ELASTICNET.PATH({1;2;3},@,0.5)"), REF_ERROR.code);
    assert.deepEqual(onEmpty("=VIF(@)"), NUM_ERROR.code);
  });

  it("answers new x as the layout cap, and weights, trials, groups and treat as never known_y's shape", () => {
    const expected: [string, string][] = [
      ["=TREND({1;2;3},{1;2;3},@)", NUM_ERROR.code],
      ["=LOGIT.PREDICT({0;1;1},{1;2;3},@)", NUM_ERROR.code],
      ["=OLS.PREDICT({1;2;3},{1;2;3},@)", NUM_ERROR.code],
      ["=WLS({1;2;3},{1;2;3},@)", REF_ERROR.code],
      ['=GLM({0;1;1},{1;2;3},"binomial",,,,,@)', REF_ERROR.code],
      ['=OLS({1;2;3},{1;2;3},TRUE,FALSE,"cluster",@)', NA_ERROR.code],
      ["=TREATMENT.EFFECT({1;2;3},@,{1;2;3})", NA_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });
});

describe("the other readers on a reference too large to lay out, on an empty sheet (#450)", () => {
  it("answers the econometric readers' line and height checks without laying the reference out", () => {
    const expected: [string, string][] = [
      ["=IV2SLS(@,{1;2},{1;2},{1;2})", VALUE_ERROR.code],
      ["=IV2SLS({1;2},@,{1;2},{1;2})", NA_ERROR.code],
      ["=IV2SLS({1;2},{1;2},@,{1;2})", NA_ERROR.code],
      ["=PANELOLS({1;2},{1;2},@,{1;2})", NA_ERROR.code],
      ["=PANELOLS({1;2},{1;2},{1;2},@)", NA_ERROR.code],
      ["=DID({1;2;3;4},{0;1;0;1},{0;0;1;1},@)", NA_ERROR.code],
      ["=DID({1;2;3;4},{0;1;0;1},{0;0;1;1},,@)", NA_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });

  it("keeps each reader's earlier checks, flags and shapes, ahead of the cap", () => {
    const expected: [string, string][] = [
      ["=TREND({1;2;3},{1;2},@)", REF_ERROR.code],
      ["=TREND({1;2;3},@,1)", REF_ERROR.code],
      ["=OLS(@,1,TRUE,1/0)", VALUE_ERROR.code],
      ["=OLS(@,1,1/0,FALSE)", NUM_ERROR.code],
      ["=PANELOLS(@,1,1,,NA())", NA_ERROR.code],
      ["=IV2SLS(@,1,1,1,NA())", NA_ERROR.code],
      ["=RIDGE(@,1,1,FALSE,1/0)", VALUE_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });

  it("still answers a reference to a missing sheet as before", () => {
    assert.deepEqual(onEmpty("=VIF(Missing!A1:XFD262144)"), REF_ERROR.code);
    assert.deepEqual(onEmpty("=VIF(@)"), NUM_ERROR.code);
  });
});

describe("the fits on a reference too large to lay out, as tall as known_y (#450)", () => {
  const xRange = `T!B1:XFD${TALL}`;
  const yRange = `T!A1:A${TALL}`;

  it("checks the sizes it needs: the reference is just past the layout cap", () => {
    assert.ok(isTooLargeToLayOut(TALL, WIDTH - 1) && !isTooLargeToLayOut(TALL - 1, WIDTH));
  });

  it("answers OLS's known_x cells as the cap once known_y's cells and known_x's shape pass, header or not", () => {
    assert.deepEqual(answerOn([tallSheet(false)], `=OLS(${yRange},${xRange})`), NUM_ERROR.code);
    assert.deepEqual(answerOn([tallSheet(true)], `=OLS(${yRange},${xRange},TRUE,TRUE)`), NUM_ERROR.code);
    assert.deepEqual(answerOn([tallSheet(true)], `=OLS(${yRange},${xRange},TRUE,FALSE)`), VALUE_ERROR.code);
  });

  it("answers a regression's error cell in known_x as the cap, since its cells are read as numbers, not errors", () => {
    assert.deepEqual(answerOn([tallSheet(false, [[4, 2, "=1/0"]])], `=OLS(${yRange},${xRange})`), NUM_ERROR.code);
  });

  it("answers an econometric column's first error cell below its header, then the cap", () => {
    const panel = (sheet: SheetData, header: boolean): CellValue =>
      answerOn([sheet], `=PANELOLS(${yRange},${xRange},${yRange},,FALSE,FALSE,${header ? "TRUE" : "FALSE"})`);
    assert.deepEqual(panel(tallSheet(false, [[4, 2, "=1/0"]]), false), DIV_ZERO_ERROR.code);
    assert.deepEqual(panel(tallSheet(false), false), NUM_ERROR.code);
    assert.deepEqual(panel(tallSheet(true, [[0, 2, "=1/0"]]), true), NUM_ERROR.code);
    assert.deepEqual(panel(tallSheet(true, [[0, 2, "=1/0"]]), false), VALUE_ERROR.code);
  });

  it("reads the first error cell column by column where known_y is a row", () => {
    const row = Array.from({ length: WIDTH }, (_, column): Placed => [0, column, column + 1]);
    const errors: Placed[] = [
      [1, 5, "=NA()"],
      [4, 0, "=1/0"],
    ];
    const sheet = sheetOf("T", [...row, ...errors]);
    assert.deepEqual(answerOn([sheet], `=PANELOLS(T!A1:XFD1,T!A2:XFD${TALL + 1},T!A1:XFD1)`), DIV_ZERO_ERROR.code);
  });

  it("skips the header column, not the header row, where known_y is a row", () => {
    const row = Array.from({ length: WIDTH }, (_, column): Placed => [0, column, column]);
    const errors: Placed[] = [
      [1, 0, "=NA()"],
      [3, 2, "=1/0"],
    ];
    const sheet = sheetOf("T", [...row, ...errors]);
    const panel = (header: string): CellValue => answerOn([sheet], `=PANELOLS(T!A1:XFD1,T!A2:XFD${TALL + 1},T!A1:XFD1,,FALSE,FALSE,${header})`);
    assert.deepEqual(panel("TRUE"), DIV_ZERO_ERROR.code);
    assert.deepEqual(panel("FALSE"), NA_ERROR.code);
  });

  it("answers DID's treated, post and event_time past the cap as not one column, after their height and error cells", () => {
    const treated = Array.from({ length: TALL }, (_, row): Placed => [row, 1, row % 2]);
    const did = (sheet: SheetData, rest: string): CellValue => answerOn([sheet], `=DID(${yRange},${rest})`);
    const wide = `T!B1:XFD${TALL}`;
    [`${wide},1`, `T!B1:B${TALL},${wide}`, `T!B1:B${TALL},T!B1:B${TALL},,,${wide}`].forEach((rest) => {
      assert.deepEqual(did(tallSheet(false, treated), rest), VALUE_ERROR.code, rest);
    });
    assert.deepEqual(did(tallSheet(false, [...treated, [6, 3, "=1/0"]]), `${wide},1`), DIV_ZERO_ERROR.code);
    assert.deepEqual(did(tallSheet(false, [...treated, [6, 3, "=1/0"]]), `T!B1:XFD${TALL + 1},1`), NA_ERROR.code);
    assert.deepEqual(did(tallSheet(false, treated), `T!B1:B${TALL},T!B1:B${TALL},,${wide}`), VALUE_ERROR.code);
  });
});

describe("TREND's new x and the layout cap (#450)", () => {
  // What main answers for each, and the draws it takes: reading new x's size first must not add one.
  const cases: readonly (readonly [string, string, number])[] = [
    ["IF(SUM(LHS(1,1))>0.5,5,7)", "7", 3],
    ["IF(SUM(LHS(1,1))>0.5,S!A1:A2,S!B1:B2)", "4", 1],
    ["IF(SUM(SAMPLE({1,2},1))>1,{5;6},{7;8})", "11", 2],
  ];
  const answerIn = (formula: string): CellValue =>
    answerOn(
      [
        sheetOf("S", [
          [0, 0, 1],
          [0, 1, 2],
          [1, 0, 3],
          [1, 1, 4],
        ]),
      ],
      formula,
    );
  const firstDraws = (): number[] => String(answerIn('=RAND()&"|"&RAND()&"|"&RAND()&"|"&RAND()')).split("|").map(Number);

  it("resolves a chosen new x once: main's answer, its decision drawn, no draw more than main", () => {
    cases.forEach(([newX, mainAnswer, mainDraws]) => {
      const [answered, drawn] = String(answerIn(`=LET(t,TREND({1;2;3},{1;2;3},${newX}),r,RAND(),IFERROR(SUM(t),"e")&"|"&r)`)).split("|");
      const draws = firstDraws().indexOf(Number(drawn));
      assert.equal(answered, mainAnswer, newX);
      assert.ok(draws >= 1 && draws <= mainDraws, `${newX}: ${draws} draws`);
    });
  });
});

/** A small generator of whole numbers below `bound`, from a seed (mulberry32, whose low bits do not cycle). */
function streamFrom(seed: number): (bound: number) => number {
  const state = { value: seed };
  return (bound) => {
    state.value = (state.value + MULBERRY_STEP) | 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const scrambled = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return Math.floor((((scrambled ^ (scrambled >>> 14)) >>> 0) / UINT32_RANGE) * bound);
  };
}

/** A grid of `rows` × `columns` cells, each a number, a blank or an error, from `next`. */
function gridFrom(next: (bound: number) => number, rows: number, columns: number): CellValue[][] {
  const choices: CellValue[] = [1, 2, "", "y", DIV_ZERO_ERROR, NA_ERROR];
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => choices[next(choices.length)] ?? ""));
}

describe("oversizedXError (#450)", () => {
  it("answers as regressionData over a blank known_x of that size, its blank cells read as the cap", () => {
    const next = streamFrom(450);
    Array.from({ length: CASES }).forEach((_, at) => {
      const yGrid = gridFrom((bound) => (next(3) === 0 ? next(bound) : 0), 1 + next(SIDE), 1 + next(SIDE));
      const size = { rows: 1 + next(SIDE), columns: 1 + next(SIDE) };
      const blank = Array.from({ length: size.rows }, () => Array.from({ length: size.columns }, (): CellValue => ""));
      const dense = regressionData(yGrid, blank);
      const expected = isSpreadsheetErrorValue(dense) && dense !== VALUE_ERROR ? dense : regressionData(yGrid, null);
      const answer = oversizedXError(yGrid, size);
      assert.deepEqual(answer, isSpreadsheetErrorValue(expected) ? expected : NUM_ERROR, `case ${at}`);
    });
  });
});

describe("withoutHeaderSize (#450)", () => {
  it("is the size withoutHeader leaves known_x, beside a row or a column of y", () => {
    const next = streamFrom(147);
    Array.from({ length: CASES }).forEach((_, at) => {
      const yGrid = gridFrom(next, 1 + next(SIDE), 1 + next(SIDE));
      const xGrid = gridFrom(next, 1 + next(SIDE), 1 + next(SIDE));
      const unheaded = withoutHeader(yGrid, xGrid).xGrid ?? [];
      const size = withoutHeaderSize(yGrid, { rows: xGrid.length, columns: xGrid[0]?.length ?? 0 });
      const rows = unheaded.length;
      assert.deepEqual(size, { rows, columns: rows === 0 ? size.columns : (unheaded[0]?.length ?? 0) }, `case ${at}`);
    });
  });
});

/** A grid's cells kept as a block too large to lay out keeps them: every cell that is not blank, at its place. */
function sparseOf(grid: CellValue[][]): SparseGrid {
  const columns = grid[0]?.length ?? 0;
  const kept = grid.flat().flatMap((value, place) => (value === "" ? [] : [{ value, place }]));
  return { size: grid.length * columns, columns, places: kept.map(({ place }) => place), values: kept.map(({ value }) => value) };
}

const transposed = (grid: CellValue[][]): CellValue[][] => Array.from({ length: grid[0]?.length ?? 0 }, (_, column) => grid.map((row) => row[column] ?? ""));

describe("firstErrorPast (#450)", () => {
  it("is the first error cell of the laid-out block past its skipped rows, read either way", () => {
    const next = streamFrom(498);
    Array.from({ length: CASES }).forEach((_, at) => {
      const grid = gridFrom(next, 1 + next(SIDE), 1 + next(SIDE));
      const skipped = next(2);
      [false, true].forEach((across) => {
        const laidOut = (across ? transposed(grid) : grid).slice(skipped);
        assert.deepEqual(firstErrorPast(sparseOf(grid), skipped, across), firstErrorCell(laidOut), `case ${at}, transposed ${across}`);
      });
    });
  });
});
