// HISTOGRAM: the issue's examples, the argument rules, the pure rules in histogram-math.ts and
// numpy-sum.ts, and properties that hold for any data. numpy's own answers are in
// test_histogramReference.ts. Generated cases print their seed; rerun with HISTOGRAM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BIN_RULES,
  BIN_WIDTHS,
  binCounts,
  binDensities,
  binEdges,
  equalEdges,
  histogram,
  outerEdges,
  ruleBinCount,
} from "../../src/engine/functions/histogram-math.ts";
import { numpyMean, numpyStd, numpySum } from "../../src/engine/functions/numpy-sum.ts";
import { MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const DATA = [3.1, 4.7, 5.2, 5.9, 6.3, 6.8, 7.0, 7.4, 7.9, 8.2, 8.8, 9.1, 9.5, 10.2, 11.0, 11.6, 12.9, 14.3, 15.8, 19.5];

/** What `formula` (RANGE standing for the values' range down column A) spills. */
const spilled = (formula: string, values: readonly StoredCellValue[] = DATA): CellValue[][] =>
  spilledBeside(
    formula.replace("RANGE", `A1:A${values.length}`),
    values.map((value) => [value]),
  );

const column = (table: CellValue[][], at: number): CellValue[] => table.slice(1).map((row) => row[at] ?? "");
const counts = (formula: string, values?: readonly StoredCellValue[]): CellValue[] => column(spilled(formula, values), 2);
const edgesOf = (table: CellValue[][]): CellValue[] => [...column(table, 0), table.at(-1)?.[1] ?? ""];

const closeTo = (actual: CellValue | undefined, expected: number): boolean => typeof actual === "number" && Math.abs(actual - expected) < 1e-12;

describe("HISTOGRAM, the issue's examples", () => {
  it('answers numpy\'s "auto" bins, the same as "sturges" and "rice" there', () => {
    const table = spilled("=HISTOGRAM(RANGE)");
    assert.deepEqual(table[0], ["left", "right", "count"]);
    assert.deepEqual(column(table, 2), [3, 7, 5, 2, 2, 1]);
    [3.1, 5.833333, 8.566667, 11.3, 14.033333, 16.766667, 19.5].forEach((edge, index) => assert.ok(Math.abs(Number(edgesOf(table)[index]) - edge) < 1e-6));
    ["sturges", "rice"].forEach((rule) => assert.deepEqual(spilled(`=HISTOGRAM(RANGE, "${rule}")`), table, rule));
  });
  it('answers "fd" and "sqrt", "scott" and "doane"', () => {
    const fd = spilled('=HISTOGRAM(RANGE, "fd")');
    assert.deepEqual(column(fd, 2), [5, 8, 4, 2, 1]);
    [3.1, 6.38, 9.66, 12.94, 16.22, 19.5].forEach((edge, index) => assert.ok(closeTo(edgesOf(fd)[index], edge)));
    assert.deepEqual(spilled('=HISTOGRAM(RANGE, "sqrt")'), fd);
    assert.deepEqual(counts('=HISTOGRAM(RANGE, "scott")'), [7, 8, 3, 2]);
    assert.deepEqual(counts('=HISTOGRAM(RANGE, "doane")'), [3, 5, 5, 3, 2, 1, 1]);
  });
  it("answers the density of 4 bins", () => {
    const table = spilled("=HISTOGRAM(RANGE, 4, TRUE)");
    assert.deepEqual(table[0], ["left", "right", "density"]);
    assert.deepEqual(column(table, 2), [0.08536585365853659, 0.0975609756097561, 0.03658536585365854, 0.024390243902439015]);
  });
});

describe("HISTOGRAM's arguments", () => {
  it("reads the rule in any case, and refuses another word or a logical", () => {
    assert.deepEqual(spilled('=HISTOGRAM(RANGE, "FD")'), spilled('=HISTOGRAM(RANGE, "fd")'));
    assert.deepEqual(spilled('=HISTOGRAM(RANGE, "stone")'), [["#VALUE!"]]);
    assert.deepEqual(spilled("=HISTOGRAM(RANGE, TRUE)"), [["#VALUE!"]]);
  });
  it("reads one cell as a count or a rule, not as a list of one edge", () => {
    const rows = [
      [1, 2],
      [2, "sturges"],
      [5, ""],
    ];
    assert.deepEqual(column(spilledBeside("=HISTOGRAM(A1:A3, B1)", rows), 2), [2, 1]);
    assert.deepEqual(spilledBeside("=HISTOGRAM(A1:A3, B2)", rows), spilledBeside('=HISTOGRAM(A1:A3, "sturges")', rows));
  });
  it("takes a whole number of bins from 1, else #NUM!", () => {
    assert.deepEqual(counts("=HISTOGRAM(RANGE, 1)"), [20]);
    assert.deepEqual(spilled("=HISTOGRAM(RANGE, 0)"), [["#NUM!"]]);
    assert.deepEqual(spilled("=HISTOGRAM(RANGE, 2.5)"), [["#NUM!"]]);
    assert.deepEqual(spilled(`=HISTOGRAM(RANGE, ${MAX_TABLE_ROWS})`), [["#NUM!"]]);
  });
  it("takes rising edges, leaving out values outside them; falling edges, one edge or text among them are #VALUE!", () => {
    assert.deepEqual(spilled("=HISTOGRAM(RANGE, {0,10,20})"), [
      ["left", "right", "count"],
      [0, 10, 13],
      [10, 20, 7],
    ]);
    assert.deepEqual(counts("=HISTOGRAM(RANGE, {5,10,10})"), [11, 0]);
    assert.deepEqual(counts("=HISTOGRAM(RANGE, {5,10,10,15})"), [11, 0, 5]);
    ["{0,10,5}", "{5}", '{0,"a",9}'].forEach((edges) => assert.deepEqual(spilled(`=HISTOGRAM(RANGE, ${edges})`), [["#VALUE!"]], edges));
  });
  it("leaves out blanks, text and logicals in a range, and answers an error among the data", () => {
    assert.deepEqual(counts("=HISTOGRAM(RANGE, 2)", [1, "", "a", true, 3]), [1, 1]);
    assert.deepEqual(spilled("=HISTOGRAM(RANGE)", [1, "=NA()", 3]), [["#N/A"]]);
    assert.deepEqual(spilled('=HISTOGRAM(RANGE, "x", TRUE)', [1, "=1/0"]), [["#DIV/0!"]]);
  });
  it("answers numpy's single bin of 0 to 1 for no numbers, and #DIV/0! for its density", () => {
    assert.deepEqual(spilled("=HISTOGRAM(RANGE)", ["", "a"]), [
      ["left", "right", "count"],
      [0, 1, 0],
    ]);
    assert.deepEqual(counts("=HISTOGRAM(RANGE, , TRUE)", ["", "a"]), ["#DIV/0!"]);
  });
  it("widens one distinct value by a half each side", () => {
    assert.deepEqual(spilled("=HISTOGRAM(RANGE)", [4, 4, 4]), [
      ["left", "right", "count"],
      [3.5, 4.5, 3],
    ]);
  });
});

describe("HISTOGRAM's pure rules", () => {
  it("sums, means and deviations as numpy: pairwise past seven values", () => {
    const values = Array.from({ length: 9 }, (_, index) => 0.1 * (index + 1));
    assert.equal(numpySum(values), 0.1 + 0.2 + (0.3 + 0.4) + (0.5 + 0.6 + (0.7 + 0.8)) + 0.9);
    assert.equal(numpySum([]), 0);
    assert.equal(numpyMean([2, 4]), 3);
    assert.equal(numpyStd([2, 4]), 1);
    assert.equal(numpyStd([2, 4], 1), Math.SQRT2);
  });
  it("spans the data, widened when constant, 0 to 1 when empty", () => {
    assert.deepEqual(outerEdges([3, 1, 2]), [1, 3]);
    assert.deepEqual(outerEdges([5]), [4.5, 5.5]);
    assert.deepEqual(outerEdges([]), [0, 1]);
  });
  it("makes one bin where a rule's width is 0", () => {
    assert.equal(ruleBinCount([], "auto"), 1);
    BIN_RULES.forEach((rule) => assert.equal(ruleBinCount([2, 2, 2], rule), 1, rule));
    assert.equal(ruleBinCount([1, 1, 1, 1, 9], "fd"), 1);
    assert.equal(BIN_WIDTHS.doane([1, 2]), 0);
  });
  it("refuses a range past the largest number, too many bins, and bins too fine to rise", () => {
    assert.equal(equalEdges([-1e308, 1e308], 2), NUM_ERROR);
    assert.equal(equalEdges([0, 1], MAX_TABLE_ROWS), NUM_ERROR);
    assert.equal(equalEdges([1, 1 + Number.EPSILON], 4), NUM_ERROR);
    assert.equal(binEdges([1, 2], { kind: "count", count: Number.NaN }), NUM_ERROR);
    assert.equal(binEdges([1, 2], { kind: "edges", edges: [] }), VALUE_ERROR);
  });
  it("closes only the last bin on the right, and counts nothing outside the edges", () => {
    assert.deepEqual(binCounts([0, 1, 1, 2, 3, 4, 5], [1, 2, 3]), [2, 2]);
    assert.deepEqual(binCounts([], [0, 1]), [0]);
  });
  it("answers #DIV/0! for a density numpy cannot divide", () => {
    assert.deepEqual(binDensities([1, 1], [0, 0, 2]), [DIV_ZERO_ERROR, 0.25]);
    assert.deepEqual(binDensities([0, 0], [0, 1, 2]), [DIV_ZERO_ERROR, DIV_ZERO_ERROR]);
    assert.equal(histogram([1], { kind: "edges", edges: [2, 1] }, false), VALUE_ERROR);
  });
});

const TRIALS = 200;
const baseSeed = Number(process.env["HISTOGRAM_SEED"] ?? Date.now() % 1_000_000);
console.log(`HISTOGRAM_SEED=${baseSeed}`);

/** Values drawn as numbers of a few magnitudes, with ties. */
function drawnValues(random: Random): number[] {
  const scale = pick(random, [1, 1e-6, 1e8]);
  const pool = Array.from({ length: 3 }, () => Math.round(random() * 10));
  return Array.from({ length: 1 + Math.floor(random() * 60) }, () => (random() < 0.3 ? pick(random, pool) : random() * 10) * scale);
}

describe("HISTOGRAM's properties over generated data", () => {
  it("every rule's bins rise from the least value to the greatest and count every value once", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = drawnValues(random);
      const rule = pick(random, BIN_RULES);
      const edges = binEdges(values, { kind: "rule", rule });
      const label = `seed ${baseSeed}: ${values.join(",")} ${rule}`;
      assert.ok(Array.isArray(edges), label);
      assert.deepEqual([edges[0], edges.at(-1)], outerEdges(values), label);
      assert.ok(
        edges.slice(1).every((edge, index) => edge > (edges[index] ?? edge)),
        label,
      );
      assert.equal(numpySum(binCounts(values, edges)), values.length, label);
    });
  });
  it('"auto" is the lesser of Sturges\' width and the Freedman-Diaconis width kept to half the square-root width', () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const values = drawnValues(random);
      const expected = Math.min(Math.max(BIN_WIDTHS.fd(values), BIN_WIDTHS.sqrt(values) / 2), BIN_WIDTHS.sturges(values));
      assert.equal(BIN_WIDTHS.auto(values), expected, `seed ${baseSeed + 1}: ${values.join(",")}`);
    });
  });
  it("densities times widths sum to 1 wherever a value is counted", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const values = drawnValues(random);
      const edges = binEdges(values, { kind: "count", count: 1 + Math.floor(random() * 20) });
      assert.ok(Array.isArray(edges));
      const area = binDensities(binCounts(values, edges), edges).reduce<number>(
        (sum, density, bin) => sum + Number(density) * ((edges[bin + 1] ?? 0) - (edges[bin] ?? 0)),
        0,
      );
      assert.ok(Math.abs(area - 1) < 1e-9, `seed ${baseSeed + 2}: ${values.join(",")} area ${area}`);
    });
  });
});
