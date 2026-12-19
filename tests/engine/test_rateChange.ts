import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { exactCommonDivisor, resampledThrough } from "../../src/engine/functions/polyphase-resample-math.ts";
import { MAX_UPFIRDN_PRODUCTS, upfirdnSamples } from "../../src/engine/functions/upfirdn-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const RAMP_LENGTH = 40;
/** sosfiltfilt pads an order-8 design's four sections by 3·(2·4 + 1) values; scipy refuses a series no longer. */
const IIR_PAD = 27;
/** Taps and series this long, each output taking every tap, need far more products than the bound allows. */
const SIDE_PAST_BOUND = 20_000;
/** A three-tap Hamming low-pass with its cutoff near 0: the edge tap, 0.08 of the 1.16 the window sums to. */
const HAMMING_EDGE_TAP = 0.08 / 1.16;

const ramp = (length: number): number[][] => Array.from({ length }, (_, at) => [at + 1]);
const answer = (formula: string, length = RAMP_LENGTH): CellValue[][] => spilledBeside(formula, ramp(length));

describe("upfirdn", () => {
  it("upsamples with zeros, convolves, and keeps every down-th sample", () => {
    assert.deepEqual(upfirdnSamples([1, 2, 3], [1, 1], { up: 2, down: 1 }, 0, 5), [1, 2, 4, 2, 3]);
    assert.deepEqual(upfirdnSamples([1, 2, 3], [1, 1], { up: 2, down: 2 }, 0, 3), [1, 4, 3]);
  });
  it("answers 0 where no tap meets a value", () => {
    assert.deepEqual(upfirdnSamples([1], [5], { up: 1, down: 1 }, 3, 2), [0, 0]);
  });
  it("reads the taps behind a delay of zeros without building them", () => {
    assert.deepEqual(upfirdnSamples([1, 2, 3], [1, 1], { up: 2, down: 1 }, 0, 7, 2), [0, 0, 1, 2, 4, 2, 3]);
    assert.deepEqual(upfirdnSamples([1, 2], [1, 2, 3, 4], { up: 1, down: 1 }, 1e9, 1, 1e9), [1]);
  });
  it("refuses more multiply-adds than its bound, counted exactly before any", () => {
    assert.ok(SIDE_PAST_BOUND * SIDE_PAST_BOUND > MAX_UPFIRDN_PRODUCTS);
    const ones = Array.from({ length: SIDE_PAST_BOUND }, () => 1);
    assert.equal(upfirdnSamples(ones, ones, { up: 1, down: 1 }, SIDE_PAST_BOUND, SIDE_PAST_BOUND), NUM_ERROR);
  });
  it("counts only the products that meet the series, so a long filter over a short series runs", () => {
    const zeros = Array.from({ length: 2001 }, () => [0]);
    assert.deepEqual(
      spilledBeside('=DECIMATE(A1:A2001,2,99999,"fir")', zeros),
      Array.from({ length: 1001 }, () => [0]),
    );
  });
});

describe("RESAMPLE.POLY", () => {
  it("refuses up or down below 1 or not whole, and a window it does not know", () => {
    ["0,1", "1,0", "-2,1", "1.5,1", "1,2.5"].forEach((rates) => assert.deepEqual(answer(`=RESAMPLE.POLY(A1:A40,${rates})`), [["#NUM!"]], rates));
    assert.deepEqual(answer('=RESAMPLE.POLY(A1:A40,2,1,"nosuchwindow")'), [["#VALUE!"]]);
  });
  it("refuses a bad rate before it reads the window, as scipy does", () => {
    assert.deepEqual(answer('=RESAMPLE.POLY(A1:A40,0,2,"nosuchwindow")'), [["#NUM!"]]);
  });
  it("gives the series back unchanged when up/down is 1 in lowest terms, the window unread as scipy leaves it", () => {
    assert.deepEqual(answer("=RESAMPLE.POLY(A1:A40,3,3)"), ramp(RAMP_LENGTH));
    assert.deepEqual(answer('=RESAMPLE.POLY(A1:A40,3,3,"nosuchwindow")'), ramp(RAMP_LENGTH));
  });
  it("refuses a row longer than the sheet's columns, which a column of that length is not", () => {
    const values = Array.from({ length: MAX_TABLE_COLUMNS / 2 + 1 }, (_, at) => at % 7);
    assert.deepEqual(spilledBeside("=RESAMPLE.POLY(A1:LCC1,2,1)", [values]), [["#NUM!"]]);
    assert.deepEqual(
      resampledThrough(values, 2, 1, [1], 0, MAX_TABLE_ROWS),
      values.flatMap((value) => [2 * value, 0]),
    );
  });
  it("answers ⌈n·up/down⌉ values, the same for 4/6 as for 2/3", () => {
    const twoThirds = answer("=RESAMPLE.POLY(A1:A40,2,3)");
    assert.equal(twoThirds.length, Math.ceil((RAMP_LENGTH * 2) / 3));
    assert.deepEqual(answer("=RESAMPLE.POLY(A1:A40,4,6)"), twoThirds);
  });
  it("reduces whole rates past 15 digits exactly, where Excel's GCD would round them", () => {
    // A typed literal keeps 15 digits, as in Excel, so the 16-digit rate is computed.
    assert.deepEqual(answer("=RESAMPLE.POLY(A1:A4,600000000000003,2*600000000000003)", 4), answer("=RESAMPLE.POLY(A1:A4,1,2)", 4));
  });
  it("finds the exact common divisor of whole numbers, coprime and at the largest safe integer too", () => {
    assert.equal(exactCommonDivisor(1200000000000006, 600000000000003), 600000000000003);
    assert.equal(exactCommonDivisor(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1), 1);
    assert.equal(exactCommonDivisor(7, 7), 7);
    assert.equal(exactCommonDivisor(12, 18), 6);
  });
  it("refuses an output longer than a sheet, before filtering", () => {
    assert.deepEqual(resampledThrough([1, 2], MAX_TABLE_ROWS, 1, [1], 0, MAX_TABLE_ROWS), NUM_ERROR);
  });
  it("spills a row series along its row", () => {
    const column = answer("=RESAMPLE.POLY(A1:A40,3,2)").map((row) => row[0]);
    assert.deepEqual(spilledBeside("=RESAMPLE.POLY(A1:AN1,3,2)", [ramp(RAMP_LENGTH).map((row) => row[0] ?? 0)]), [column]);
  });
});

describe("DECIMATE", () => {
  it("refuses q below 1, n below 0, either not whole, and a filter type or flag it does not know", () => {
    ["0", "1.5", "2,-1", "2,2.5"].forEach((args) => assert.deepEqual(answer(`=DECIMATE(A1:A40,${args})`), [["#NUM!"]], args));
    ['2,,"cheby"', '2,,"iir","maybe"'].forEach((args) => assert.deepEqual(answer(`=DECIMATE(A1:A40,${args})`), [["#VALUE!"]], args));
  });
  it("designs an order-0 FIR filter as the single tap 1, as scipy does", () => {
    assert.deepEqual(answer('=DECIMATE(A1:A4,2,0,"fir")', 4), [[1], [3]]);
  });
  it("answers a q far past the series with one value, never building the padding", () => {
    const one = answer('=DECIMATE(A1:A4,1000000000,2,"fir")', 4);
    assert.ok(one.length === 1 && typeof one[0]?.[0] === "number");
  });
  it("keeps a q up to the largest safe integer exact, and refuses one past it", () => {
    const centred = spilledBeside('=DECIMATE(A1:A2,2^53-1,2,"fir")', [[0], [1]])[0]?.[0];
    assert.ok(typeof centred === "number" && Math.abs(centred - HAMMING_EDGE_TAP) < 1e-12, String(centred));
    ["1E20", "2^53"].forEach((q) => assert.deepEqual(spilledBeside(`=DECIMATE(A1:A2,${q},2,"fir")`, [[0], [1]]), [["#NUM!"]], q));
  });
  it("keeps FIRWIN's and CHEBY1's bounds: refuses past them, designs just inside", () => {
    const zeros = [[0], [0], [0], [0]];
    ["=RESAMPLE.POLY(A1:A4,1,5000)", '=DECIMATE(A1:A4,5000,,"fir")', '=DECIMATE(A1:A4,2,101,"iir",FALSE)'].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, zeros), [["#NUM!"]], formula),
    );
    assert.deepEqual(spilledBeside("=RESAMPLE.POLY(A1:A4,1,4999)", zeros), [[0]]);
    assert.deepEqual(spilledBeside('=DECIMATE(A1:A4,2,100,"iir",FALSE)', zeros), [[0], [0]]);
  });
  it("refuses an FIR q of 1, whose cutoff is the Nyquist frequency, as firwin does", () => {
    assert.deepEqual(answer('=DECIMATE(A1:A40,1,,"fir")'), [["#NUM!"]]);
  });
  it("refuses a zero-phase IIR run on a series no longer than its padding (#N/A), but filters it one way", () => {
    assert.deepEqual(answer("=DECIMATE(A1:A27,2)", IIR_PAD), [["#N/A"]]);
    assert.equal(answer("=DECIMATE(A1:A27,2,,,FALSE)", IIR_PAD).length, Math.ceil(IIR_PAD / 2));
    assert.equal(answer("=DECIMATE(A1:A28,2)", IIR_PAD + 1).length, Math.ceil((IIR_PAD + 1) / 2));
  });
  it("keeps ⌈n/q⌉ values whichever filter, and reads its words in any case", () => {
    ['3,,"fir"', '3,,"FIR",FALSE', "3", "3,,,FALSE"].forEach((args) =>
      assert.equal(answer(`=DECIMATE(A1:A40,${args})`).length, Math.ceil(RAMP_LENGTH / 3), args),
    );
    assert.deepEqual(answer('=DECIMATE(A1:A40,3,,"IIR")'), answer("=DECIMATE(A1:A40,3)"));
  });
});
