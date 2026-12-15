import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_TABLE_COLUMNS } from "../../src/engine/cellArray.ts";
import { centralFrequency, cwt, MAX_CWT_PRODUCTS } from "../../src/engine/functions/cwt-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const LENGTH = 30;
const MORLET_CENTRAL = 13 / 16;
const MEXICAN_HAT_CENTRAL = 4 / 16;
/** A scale whose kernel is far longer than the series, so each of its sums takes a product per point. */
const WIDE_SCALE = 1e6;

const wave = Array.from({ length: LENGTH }, (_, at) => Math.sin(at / 3) + at / 10);
const answer = (formula: string): CellValue[][] =>
  spilledBeside(
    formula,
    wave.map((value) => [value]),
  );

describe("CWT refusals", () => {
  it("refuses a scale not above 0, a sampling period not above 0, and a scale too small for the grid", () => {
    ["{1,0}", "{-2}", "{0.0624}"].forEach((scales) => assert.deepEqual(answer(`=CWT(A1:A30,${scales},"morl")`), [["#NUM!"]], scales));
    ["0", "-1"].forEach((period) => assert.deepEqual(answer(`=CWT(A1:A30,{1,2},"mexh",${period})`), [["#NUM!"]], period));
  });
  it("refuses a wavelet it does not know or left out, and reads one in any case", () => {
    ['"db4"', '"cmor"', "1", '""', ""].forEach((name) => assert.deepEqual(answer(`=CWT(A1:A30,{1,2},${name})`), [["#VALUE!"]], name));
    assert.deepEqual(answer('=CWT(A1:A30,{1,2},"MORL")'), answer('=CWT(A1:A30,{1,2},"morl")'));
  });
  it("refuses rows wider than the sheet and more products than its bound, before convolving", () => {
    assert.equal(
      cwt(
        Array.from({ length: MAX_TABLE_COLUMNS }, () => 1),
        [1],
        "morl",
        1,
      ),
      NUM_ERROR,
    );
    const wideScalesAtBound = MAX_CWT_PRODUCTS / (LENGTH + 1) / LENGTH;
    assert.equal(
      cwt(
        wave,
        Array.from({ length: Math.ceil(wideScalesAtBound) + 1 }, () => WIDE_SCALE),
        "morl",
        1,
      ),
      NUM_ERROR,
    );
    assert.ok(!(cwt(wave, [WIDE_SCALE], "morl", 1) === NUM_ERROR));
  });
});

describe("CWT layout", () => {
  it("finds pywt's central frequencies on the precision-12 grid", () => {
    assert.deepEqual([centralFrequency("morl"), centralFrequency("mexh")], [MORLET_CENTRAL, MEXICAN_HAT_CENTRAL]);
  });
  it("spills a row per scale: its frequency, central ÷ scale ÷ sampling period, then a coefficient per point", () => {
    const grid = answer('=CWT(A1:A30,{1,2,8},"morl",0.5)');
    assert.deepEqual(
      grid.map((row) => row[0]),
      [1, 2, 8].map((scale) => MORLET_CENTRAL / scale / 0.5),
    );
    assert.ok(grid.every((row) => row.length === LENGTH + 1 && row.every((cell) => typeof cell === "number")));
  });
  it("answers a row series as the same series in a column", () => {
    assert.deepEqual(spilledBeside('=CWT(A1:AD1,{1,3},"mexh")', [wave]), answer('=CWT(A1:A30,{1,3},"mexh")'));
  });
});
