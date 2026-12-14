import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_TABLE_ROWS } from "../../src/engine/cellArray.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { resampledThrough } from "../../src/engine/functions/polyphase-resample-math.ts";
import { upfirdnSamples } from "../../src/engine/functions/upfirdn-math.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const RAMP_LENGTH = 40;
/** sosfiltfilt pads an order-8 design's four sections by 3·(2·4 + 1) values; scipy refuses a series no longer. */
const IIR_PAD = 27;

const ramp = (length: number): number[][] => Array.from({ length }, (_, at) => [at + 1]);
const answer = (formula: string, length = RAMP_LENGTH): CellValue[][] => spilledBeside(formula, ramp(length));

describe("upfirdn", () => {
  it("upsamples with zeros, convolves, and keeps every down-th sample", () => {
    assert.deepEqual(upfirdnSamples([1, 2, 3], [1, 1], 2, 1, 0, 5), [1, 2, 4, 2, 3]);
    assert.deepEqual(upfirdnSamples([1, 2, 3], [1, 1], 2, 2, 0, 3), [1, 4, 3]);
  });
  it("answers 0 where no tap meets a value", () => {
    assert.deepEqual(upfirdnSamples([1], [5], 1, 1, 3, 2), [0, 0]);
  });
});

describe("RESAMPLE.POLY", () => {
  it("refuses up or down below 1 or not whole, and a window it does not know", () => {
    ["0,1", "1,0", "-2,1", "1.5,1", "1,2.5"].forEach((rates) => assert.deepEqual(answer(`=RESAMPLE.POLY(A1:A40,${rates})`), [["#NUM!"]], rates));
    assert.deepEqual(answer('=RESAMPLE.POLY(A1:A40,2,1,"nosuchwindow")'), [["#VALUE!"]]);
  });
  it("gives the series back unchanged when up/down is 1 in lowest terms", () => {
    assert.deepEqual(answer("=RESAMPLE.POLY(A1:A40,3,3)"), ramp(RAMP_LENGTH));
  });
  it("answers ⌈n·up/down⌉ values, the same for 4/6 as for 2/3", () => {
    const twoThirds = answer("=RESAMPLE.POLY(A1:A40,2,3)");
    assert.equal(twoThirds.length, Math.ceil((RAMP_LENGTH * 2) / 3));
    assert.deepEqual(answer("=RESAMPLE.POLY(A1:A40,4,6)"), twoThirds);
  });
  it("refuses an output longer than a sheet, before filtering", () => {
    assert.deepEqual(resampledThrough([1, 2], MAX_TABLE_ROWS, 1, [1], 0), NUM_ERROR);
  });
  it("spills a row series along its row", () => {
    const column = answer("=RESAMPLE.POLY(A1:A40,3,2)").map((row) => row[0]);
    assert.deepEqual(spilledBeside("=RESAMPLE.POLY(A1:AN1,3,2)", [ramp(RAMP_LENGTH).map((row) => row[0] ?? 0)]), [column]);
  });
});

describe("DECIMATE", () => {
  it("refuses q or n below 1 or not whole, and a filter type or flag it does not know", () => {
    ["0", "1.5", "2,0", "2,2.5"].forEach((args) => assert.deepEqual(answer(`=DECIMATE(A1:A40,${args})`), [["#NUM!"]], args));
    ['2,,"cheby"', '2,,"iir","maybe"'].forEach((args) => assert.deepEqual(answer(`=DECIMATE(A1:A40,${args})`), [["#VALUE!"]], args));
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
