// IMEXP holds e^re at the largest number when z has an imaginary part, as Excel records `IMEXP("1e3+1i")`;
// a real z whose e^x overflows stays #NUM! (#1026). Rerun with IMEXP_HELD_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exp, heldExpTimes } from "../../src/engine/functions/complex-math.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const LARGEST = Number.MAX_VALUE;
const OVERFLOW_EXPONENT = Math.log(LARGEST);

describe("heldExpTimes", () => {
  it("holds an overflowing e^x at the largest number when asked", () => {
    assert.equal(heldExpTimes(1000, 0.5, true), LARGEST * 0.5);
    assert.equal(heldExpTimes(710, -1, true), -LARGEST);
    assert.equal(heldExpTimes(1000, 0, true), 0);
  });

  it("lets it overflow when not asked", () => {
    assert.equal(heldExpTimes(1000, 0.5, false), Infinity);
    assert.equal(heldExpTimes(1000, -1, false), -Infinity);
  });

  it("leaves e^x below the overflow point alone either way", () => {
    [0, 1, -1, 700, 709, -745, -1000].forEach((x) => {
      assert.equal(heldExpTimes(x, 0.5, true), heldExpTimes(x, 0.5, false), String(x));
    });
    assert.equal(heldExpTimes(1, 1, true), Math.E);
  });
});

describe("IMEXP past the overflow point, as recorded on Mac en-US, Mac ja-JP and Win ja-JP", () => {
  it("holds the magnitude at the largest number for a z with an imaginary part", () => {
    assert.equal(formulaValue('=IMEXP("1e3+1i")'), "9.71297746009434E+307+1.51270661257499E+308i");
  });

  it("is #NUM! for a real z", () => {
    assert.equal(formulaValue('=IMEXP("1000")'), "#NUM!");
  });

  it("is #NUM! when the imaginary part is past the sin and cos limit", () => {
    assert.equal(formulaValue('=IMEXP("1e10+1e10i")'), "#NUM!");
  });
});

describe("IMEXP past the overflow point, unrecorded", () => {
  it("holds the magnitude just past the overflow point too, not answering the exact e^z", () => {
    assert.equal(formulaValue("=IMEXP(COMPLEX(710,0.7853981633974483))"), "1.27116100615365E+308+1.27116100615365E+308i");
  });

  it("holds the magnitude for any sign of the imaginary part", () => {
    assert.equal(formulaValue('=IMEXP("1000-2i")'), "-7.48104311155468E+307-1.6346377417525E+308i");
  });

  it("leaves a negative real part's vanishing e^x alone", () => {
    assert.equal(formulaValue('=IMEXP("-1000+1i")'), "0");
  });
});

const baseSeed = Number(process.env["IMEXP_HELD_SEED"] ?? Date.now() % 1_000_000);
const IMAGINARY_SPAN = 1e6;
const REAL_SPAN = 5000;

describe(`exp over generated complex numbers (seed ${baseSeed})`, () => {
  it("holds e^re at the largest number past the overflow point when the imaginary part is not 0", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const re = OVERFLOW_EXPONENT + random() * REAL_SPAN;
      const im = (random() - 0.5) * IMAGINARY_SPAN || 1;
      assert.deepEqual(exp({ re, im }), { re: LARGEST * Math.cos(im), im: LARGEST * Math.sin(im) }, `seed ${baseSeed}: ${re}+${im}i`);
      assert.equal(exp({ re, im: 0 })?.re, Infinity, `seed ${baseSeed}: ${re}`);
    });
  });

  it("answers the same below the overflow point whether held or not", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 500 }).forEach(() => {
      const x = OVERFLOW_EXPONENT - random() * REAL_SPAN;
      const factor = random() * 2 - 1;
      assert.equal(heldExpTimes(x, factor, true), heldExpTimes(x, factor, false), `seed ${baseSeed}: ${x}·${factor}`);
    });
  });
});
