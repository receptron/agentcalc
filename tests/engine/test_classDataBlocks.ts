// The class readers (LDA, QDA, NAIVEBAYES, KNN, TREE, MLP, SVM, MNLOGIT, ORDLOGIT and their predictions) over a
// reference reaching past the sheet read only its stored cells: a huge, mostly blank block answers its shape's error at once
// rather than being laid out, and a whole-column reference answers as the block holding the data does. Then the
// shared readers both ways: a block kept as its stored cells reads as the same block laid out, over generated grids
// that print their seed; rerun them with CLASS_BLOCKS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import type { SparseGrid } from "../../src/engine/sparseCells.ts";
import { blocksWithoutHeader, classData, pointsOf } from "../../src/engine/functions/class-data-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, REF_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { AT_ONCE, sheet, type Rows } from "./rawCellSheets.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

/** x1, x2 and a class per row: three overlapping classes, so every fit converges. */
const DATA: Rows = [
  [1.2, 0.4, "a"],
  [0.8, 1.9, "b"],
  [2.5, 1.1, "c"],
  [1.9, 0.7, "a"],
  [0.3, 1.4, "b"],
  [2.2, 2.4, "c"],
  [1.1, 1.2, "a"],
  [1.5, 2.1, "b"],
  [2.9, 0.9, "c"],
  [0.7, 0.2, "a"],
  [1.3, 2.6, "b"],
  [2.4, 1.8, "c"],
  [1.6, 1.0, "b"],
  [2.0, 1.5, "a"],
  [0.9, 0.9, "c"],
];
const HEADED: Rows = [["y", "u", "v"], ...DATA.map(([u, v, y]) => [y ?? "", u ?? "", v ?? ""])];
const ORDINAL: Rows = [["y", "u"], ...DATA.map(([u, , y]) => [y === "a" ? 1 : y === "b" ? 2 : 3, u ?? ""])];
const ORDER: Rows = [[3], [1], [2]];
/** Durations, events and one covariate for COXPH. */
const SURVIVAL: Rows = [
  [5, 1, 0.2],
  [8, 0, 1.4],
  [3, 1, 0.9],
  [12, 1, 0.1],
  [7, 1, 1.8],
  [9, 0, 0.6],
];

/** Sheet1 as calculated with `formula` in A1, beside the data on D, the headed data on H, ordinal data on O and
 *  an order on R, survival data on C; E holds only A1. */
function sheetOf(formula: string): CellValue[][] {
  const [first] = new SpreadsheetEngine().calculateWorkbook([
    sheet("Sheet1", [[formula]]),
    sheet("D", DATA),
    sheet("H", HEADED),
    sheet("O", ORDINAL),
    sheet("R", ORDER),
    sheet("E", [[1]]),
    sheet("C", SURVIVAL),
  ]);
  return first?.data ?? [];
}

const HUGE = "E!A1:XFD262144";
/** Starting weights for MLP over D: two inputs, one hidden unit, three classes. */
const MLP_WEIGHTS = "{0.5,-0.5,0.1,1,-1,0.5,0,0.2,-0.2}";

describe("a class reader over a huge, mostly blank reference", () => {
  it("answers #REF! for known_x, known_y or new_x of the wrong shape at once, as for a small block", AT_ONCE, () => {
    ["TREE(", "LDA(", "QDA(", "NAIVEBAYES(", "KNN("].forEach((call) => {
      const rest = call === "KNN(" ? ",,1)" : ")";
      assert.equal(sheetOf(`=${call}${HUGE},1${rest}`)[0]?.[0], "#REF!", call);
      assert.equal(sheetOf(`=${call}1,${HUGE}${rest}`)[0]?.[0], "#REF!", call);
      assert.equal(sheetOf(`=${call}E!A1:B2,1${rest}`)[0]?.[0], "#REF!", call);
    });
    assert.equal(sheetOf(`=TREE.PREDICT(1,1,${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=LDA(D!A1:B15,D!C1:C15,${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MNLOGIT.PREDICT(D!C1:C15,D!A1:B15,${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=COXPH.PREDICT(C!A1:A6,C!B1:B6,C!C1:C6,${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MNLOGIT(${HUGE},1)`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MNLOGIT(1,${HUGE},TRUE)`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MLP(${HUGE},1,1,0)`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MLP(1,${HUGE},1,0)`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=MLP.PREDICT({0;1},{0;1},1,{1,1,0,0},${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=SVM(${HUGE},1)`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=SVM(1,${HUGE})`)[0]?.[0], "#REF!");
    assert.equal(sheetOf(`=SVM.PREDICT({0;1},{0;1},${HUGE})`)[0]?.[0], "#REF!");
  });
  it("answers a huge block of the right shape with no complete observation as a small one, at once", AT_ONCE, () => {
    assert.deepEqual(sheetOf(`=ORDLOGIT(E!A1:A262144,${HUGE})`), sheetOf("=ORDLOGIT(E!A1:A3,E!A1:C3)"));
    assert.deepEqual(sheetOf(`=TREE(${HUGE},E!A1:A262144)`), sheetOf("=TREE(E!A1:C3,E!A1:A3)"));
  });
  it("answers #VALUE! for new_x of the right width holding a blank cell past the sheet", AT_ONCE, () => {
    assert.equal(sheetOf("=TREE.PREDICT(D!A1:B15,D!C1:C15,D!A1:B1048576)")[0]?.[0], "#VALUE!");
    assert.equal(sheetOf("=LDA(D!A1:B15,D!C1:C15,D!A1:B1048576)")[0]?.[0], "#VALUE!");
    assert.equal(sheetOf(`=MLP.PREDICT(D!A1:B15,D!C1:C15,1,${MLP_WEIGHTS},D!A1:B1048576)`)[0]?.[0], "#VALUE!");
    assert.equal(sheetOf("=SVM.PREDICT(D!A1:B15,D!C1:C15,D!A1:B1048576)")[0]?.[0], "#VALUE!");
    assert.equal(sheetOf("=MNLOGIT.PREDICT(H!A2:A16,H!B2:C16,D!A1:B1048576)")[0]?.[0], "#VALUE!");
    assert.equal(sheetOf("=COXPH.PREDICT(C!A1:A6,C!B1:B6,C!C1:C6,C!C1:C1048576)")[0]?.[0], "#VALUE!");
    assert.equal(typeof sheetOf("=COXPH.PREDICT(C!A1:A6,C!B1:B6,C!C1:C6,C!C1:C6)")[1]?.[0], "number");
  });
  it("leaves out the blank observations past the sheet: whole columns answer as the block holding the data", AT_ONCE, () => {
    const pairs = [
      ["=TREE.PREDICT(D!A:B,D!C:C,D!A1:B3)", "=TREE.PREDICT(D!A1:B15,D!C1:C15,D!A1:B3)"],
      ['=TREE(D!A:B,D!C:C,,,,"importance")', '=TREE(D!A1:B15,D!C1:C15,,,,"importance")'],
      ['=LDA(D!A:B,D!C:C,D!A1:B3,"proba")', '=LDA(D!A1:B15,D!C1:C15,D!A1:B3,"proba")'],
      ["=KNN(D!A:B,D!C:C,D!A1:B3,3)", "=KNN(D!A1:B15,D!C1:C15,D!A1:B3,3)"],
      [`=MLP.PREDICT(D!A:B,D!C:C,1,${MLP_WEIGHTS},D!A1:B3,,"proba")`, `=MLP.PREDICT(D!A1:B15,D!C1:C15,1,${MLP_WEIGHTS},D!A1:B3,,"proba")`],
      ['=SVM.PREDICT(D!A:B,D!C:C,D!A1:B3,,,,"decision")', '=SVM.PREDICT(D!A1:B15,D!C1:C15,D!A1:B3,,,,"decision")'],
      ['=MNLOGIT(H!A:A,H!B:C,TRUE,"coef")', '=MNLOGIT(H!A1:A16,H!B1:C16,TRUE,"coef")'],
      ["=MNLOGIT.PREDICT(H!A2:A1048576,H!B2:C1048576,D!A1:B3)", "=MNLOGIT.PREDICT(H!A2:A16,H!B2:C16,D!A1:B3)"],
      ['=ORDLOGIT(O!A:A,O!B:B,"logit",TRUE,R!A:A)', '=ORDLOGIT(O!A1:A16,O!B1:B16,"logit",TRUE,R!A1:A3)'],
      ['=ORDLOGIT(O!A:A,O!B:B,"logit",TRUE,R!A1:XFD262144)', '=ORDLOGIT(O!A1:A16,O!B1:B16,"logit",TRUE,R!A1:A3)'],
    ];
    pairs.forEach(([whole, bounded]) => {
      const expected = sheetOf(bounded ?? "");
      assert.ok(!String(expected[0]?.[0]).startsWith("#"), bounded);
      assert.deepEqual(sheetOf(whole ?? ""), expected, whole);
    });
  });
});

const SEED = Number(process.env["CLASS_BLOCKS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 3000;
const POOLS: CellValue[][] = [
  [1, 2, 3, 0.5, -1],
  ["", "", 1, 2],
  ["a", "B", "b", 1, 2, true, false, ""],
  [NA_ERROR, DIV_ZERO_ERROR, 1, ""],
];
// How often a stored cell holding "" is kept rather than left out, as a cell inside the sheet is.
const KEEPS_BLANK = 0.3;
const MOST_ROWS = 6;
// How often known_x has the shape known_y asks for, rather than any shape.
const MATCHING = 0.7;

const below = (random: Random, count: number): number => Math.floor(random() * count);

const gridOf = (random: Random, pool: CellValue[], height: number, width: number): CellValue[][] =>
  Array.from({ length: height }, () => Array.from({ length: width }, () => pick(random, pool)));

/** The grid kept as a reference past the sheet keeps it: every cell that is not blank at its place, some blank ones too. */
function storedOf(random: Random, grid: CellValue[][]): SparseGrid {
  const columns = grid[0]?.length ?? 0;
  const kept = grid.flatMap((row, at) =>
    row.flatMap((cell, column) => (cell !== "" || random() < KEEPS_BLANK ? [{ place: at * columns + column, cell }] : [])),
  );
  return { size: grid.length * columns, columns, places: kept.map(({ place }) => place), values: kept.map(({ cell }) => cell) };
}

/** known_y one column, one row or neither, and known_x mostly of the matching shape. */
function generatedPair(random: Random): { y: CellValue[][]; x: CellValue[][] } {
  const pool = pick(random, POOLS);
  const [height, width] = pick(random, [
    [1, 1 + below(random, MOST_ROWS)],
    [below(random, MOST_ROWS), 1],
    [below(random, MOST_ROWS), below(random, MOST_ROWS)],
  ]);
  const byRows = height === 1 && (width ?? 0) > 1;
  const count = byRows ? (width ?? 0) : (height ?? 0);
  const matching = random() < MATCHING;
  const variables = 1 + below(random, 4);
  const [xHeight, xWidth] = matching ? (byRows ? [variables, count] : [count, variables]) : [below(random, MOST_ROWS), 1 + below(random, MOST_ROWS)];
  return { y: gridOf(random, pool, height ?? 0, width ?? 0), x: gridOf(random, pool, xHeight, xWidth) };
}

describe("the class readers over a block kept as its stored cells", () => {
  it(`read it as the same block laid out (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const { y, x } = generatedPair(random);
      const [ys, xs] = [storedOf(random, y), storedOf(random, x)];
      assert.deepEqual(classData(ys, xs), classData(y, x), JSON.stringify({ y, x }));
      assert.deepEqual(classData(y, xs), classData(y, x), JSON.stringify({ y, x }));
      const [laid, kept] = [blocksWithoutHeader(y, x), blocksWithoutHeader(ys, xs)];
      assert.deepEqual([kept.yName, kept.names(), classData(kept.y, kept.x)], [laid.yName, laid.names(), classData(laid.y, laid.x)], JSON.stringify({ y, x }));
      const byRows = random() < 0.5;
      assert.deepEqual(pointsOf(xs, x[0]?.length ?? 0, byRows), pointsOf(x, x[0]?.length ?? 0, byRows), JSON.stringify({ x, byRows }));
      assert.deepEqual(pointsOf(xs, x.length, byRows), pointsOf(x, x.length, byRows), JSON.stringify({ x, byRows }));
    });
  });
  it("answers the first error, y's before x's, then #REF! for x of another shape, then #VALUE! for a blank new x", () => {
    const sparse = (columns: number, size: number, places: number[], values: CellValue[]): SparseGrid => ({ size, columns, places, values });
    assert.equal(classData(sparse(1, 4, [0, 2], ["a", NA_ERROR]), sparse(2, 8, [1], [DIV_ZERO_ERROR])), NA_ERROR);
    assert.equal(classData(sparse(1, 4, [0], ["a"]), sparse(2, 6, [0, 1], [1, 2])), REF_ERROR);
    assert.equal(pointsOf(sparse(2, 4, [0, 1, 2], [1, 2, 3]), 2, false), VALUE_ERROR);
    assert.equal(pointsOf(sparse(2, 4, [0, 1, 2], [1, 2, 3]), 3, false), REF_ERROR);
    assert.deepEqual(pointsOf(sparse(2, 4, [0, 1, 2, 3], [1, 2, 3, 4]), 2, true), [
      [1, 3],
      [2, 4],
    ]);
  });
  it("reads a header's names only when asked: a header past every array's length still reads its data", () => {
    const tall: SparseGrid = { size: 2 ** 40, columns: 1, places: [0], values: ["u"] };
    const read = blocksWithoutHeader([["y", "a", "b"]], tall);
    assert.equal(read.yName, "y");
    assert.equal(classData(read.y, read.x), REF_ERROR);
    const wide: SparseGrid = { size: 2 ** 40, columns: 2 ** 40, places: [0], values: ["u"] };
    const across = blocksWithoutHeader([["y"], ["a"]], wide);
    assert.equal(classData(across.y, across.x), REF_ERROR);
  });
  it("keeps only the observations stored whole, in order, and none from an empty block", () => {
    const y: SparseGrid = { size: 5, columns: 1, places: [0, 3, 4], values: ["b", "a", "b"] };
    const x: SparseGrid = { size: 10, columns: 2, places: [0, 1, 2, 3, 6, 8, 9], values: [1, 2, 3, 4, 5, 6, 7] };
    assert.deepEqual(classData(y, x), {
      labels: ["b", "b"],
      rows: [
        [1, 2],
        [6, 7],
      ],
      byRows: false,
    });
    assert.equal(classData({ size: 0, columns: 0, places: [], values: [] }, []), REF_ERROR);
  });
});
