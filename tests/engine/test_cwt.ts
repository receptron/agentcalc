import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_TABLE_COLUMNS } from "../../src/engine/cellArray.ts";
import { convolutionProducts, convolutionTermOrder, termsAt } from "../../src/engine/functions/convolution-work-math.ts";
import { centralFrequency, cwt, MAX_CWT_PRODUCTS, productsFor } from "../../src/engine/functions/cwt-math.ts";
import { orderedDot } from "../../src/engine/functions/ordered-dot-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const LENGTH = 30;
const MORLET_CENTRAL = 13 / 16;
const MEXICAN_HAT_CENTRAL = 4 / 16;
/** 10,000 points at scale 625: a kernel of 10,001 samples and 75,010,000 products, under the bound; two such scales pass it. */
const BOUND_SERIES = 10_000;
const BOUND_SCALE = 625;
const PRODUCTS_AT_BOUND_SCALE = 75_010_000;
/** pywt 1.10.0: cwt([0, 1.5E308, 1.5E308, 1.5E308, -1.5E308], [5], "mexh"), finite though a sum in order overflows. */
const PYWT_ORDER_OVERFLOW = [1.048635177998328e308, 1.2304748215800902e308, 1.249444280872791e308, 1.136587444349594e308, 8.922905372870558e307];
/** pywt 1.10.0, "mexh" at scale 2048 (a kernel longer than the series): [1, 2^80, −2^80, 0, 0, 0] and its mirror. */
const PYWT_SWAP_SCALE = 2048;
const PYWT_SWAP_BIG = 2 ** 80;
const PYWT_SWAP_FORWARD = [0, 0, 0, 0, 0, 0.15335942324363452];
const PYWT_SWAP_MIRRORED = [1.8540016644043765e23, 0.1532985404525523, 0, 0, 0, 0];

const wave = Array.from({ length: LENGTH }, (_, at) => Math.sin(at / 3) + at / 10);
const answer = (formula: string): CellValue[][] =>
  spilledBeside(
    formula,
    wave.map((value) => [value]),
  );

describe("CWT refusals", () => {
  it("refuses a scale not above 0, a sampling period of 0, and a scale too small for the grid", () => {
    ["{1,0}", "{-2}", "{0.0624}"].forEach((scales) => assert.deepEqual(answer(`=CWT(A1:A30,${scales},"morl")`), [["#NUM!"]], scales));
    assert.deepEqual(answer('=CWT(A1:A30,{1,2},"mexh",0)'), [["#NUM!"]]);
  });
  it("takes a negative sampling period as pywt does: negative frequencies, the same coefficients", () => {
    const negative = answer('=CWT(A1:A30,{1,2},"mexh",-1)');
    const positive = answer('=CWT(A1:A30,{1,2},"mexh",1)');
    assert.deepEqual(
      negative.map((row) => row[0]),
      [-MEXICAN_HAT_CENTRAL, -MEXICAN_HAT_CENTRAL / 2],
    );
    assert.deepEqual(
      negative.map((row) => row.slice(1)),
      positive.map((row) => row.slice(1)),
    );
  });
  it("keeps a sum finite where only its order overflows, as pywt's is", () => {
    const transform = cwt([0, 1.5e308, 1.5e308, 1.5e308, -1.5e308], [5], "mexh", 1);
    assert.ok(typeof transform === "object" && "coefficients" in transform);
    const row = transform.coefficients[0] ?? [];
    assert.equal(row.length, PYWT_ORDER_OVERFLOW.length);
    row.forEach((value, at) => assert.ok(Math.abs(value / (PYWT_ORDER_OVERFLOW[at] ?? 0) - 1) < 1e-12, `${at}: ${value}`));
  });
  it("refuses a wavelet it does not know or left out, and reads one in any case", () => {
    ['"db4"', '"cmor"', "1", '""', ""].forEach((name) => assert.deepEqual(answer(`=CWT(A1:A30,{1,2},${name})`), [["#VALUE!"]], name));
    assert.deepEqual(answer('=CWT(A1:A30,{1,2},"MORL")'), answer('=CWT(A1:A30,{1,2},"morl")'));
    assert.deepEqual(answer("=CWT(A1:A30,{1,2})"), [["#ERROR!"]]);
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
    const zeros = Array.from({ length: BOUND_SERIES }, () => 0);
    assert.equal(productsFor(BOUND_SERIES, [BOUND_SCALE]), PRODUCTS_AT_BOUND_SCALE);
    assert.ok(PRODUCTS_AT_BOUND_SCALE <= MAX_CWT_PRODUCTS && 2 * PRODUCTS_AT_BOUND_SCALE > MAX_CWT_PRODUCTS);
    assert.equal(cwt(zeros, [BOUND_SCALE, BOUND_SCALE], "morl", 1), NUM_ERROR);
  });
});

describe("CWT products and their sums", () => {
  it("counts the products of the kept positions exactly, as np.convolve takes them", () => {
    assert.deepEqual(
      Array.from({ length: 9 }, (_, k) => termsAt(5, 3, k - 1)),
      [0, 1, 2, 3, 3, 3, 2, 1, 0],
    );
    assert.equal(convolutionProducts(5, 3, 0, 7), 15);
    assert.equal(convolutionProducts(5, 3, 2, 0), 0);
  });
  it("sums products in order, and again divided down where only the order overflows", () => {
    const one = (): number => 1;
    const of =
      (values: readonly number[]) =>
      (term: number): number =>
        values[term] ?? 0;
    assert.equal(orderedDot(3, of([1, 2, 3]), of([4, 5, 6])), 32);
    assert.equal(orderedDot(0, of([]), one), 0);
    assert.equal(orderedDot(3, of([1.5e308, 1.5e308, -1.5e308]), one), 1.5e308);
    // The true sum, −3E308, is past the largest number in any order.
    assert.equal(orderedDot(3, of([-1.5e308, -1.5e308, 1.5e308]), of([2, 2, 2])), Number.NEGATIVE_INFINITY);
    assert.equal(orderedDot(2, of([Number.MAX_VALUE, Number.MAX_VALUE]), one), Number.POSITIVE_INFINITY);
    assert.equal(orderedDot(2, of([Number.MAX_VALUE, -Number.MAX_VALUE]), of([2, 2])), 0);
  });
});

describe("CWT summation order", () => {
  it("walks the series forward unless the kernel is longer, as np.convolve swaps its operands", () => {
    const terms = (seriesLength: number, kernelLength: number, count: number): number[] =>
      Array.from({ length: count }, (_, term) => convolutionTermOrder(seriesLength, kernelLength, count)(term));
    assert.deepEqual(terms(5, 3, 3), [0, 1, 2]);
    assert.deepEqual(terms(4, 4, 4), [0, 1, 2, 3]);
    assert.deepEqual(terms(3, 5, 3), [2, 1, 0]);
    assert.deepEqual(terms(3, 5, 1), [0]);
    assert.deepEqual(terms(3, 5, 0), []);
  });
  it("cancels large terms in pywt's order where the kernel is longer than the series", () => {
    const row = (x: number[]): number[] => {
      const transform = cwt(x, [PYWT_SWAP_SCALE], "mexh", 1);
      assert.ok(typeof transform === "object" && "coefficients" in transform);
      return (transform.coefficients[0] ?? []).map((value) => value + 0);
    };
    assert.deepEqual(row([1, PYWT_SWAP_BIG, -PYWT_SWAP_BIG, 0, 0, 0]), PYWT_SWAP_FORWARD);
    assert.deepEqual(row([0, 0, 0, -PYWT_SWAP_BIG, PYWT_SWAP_BIG, 1]), PYWT_SWAP_MIRRORED);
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
