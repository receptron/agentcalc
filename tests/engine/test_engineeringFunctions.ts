// Engineering functions (#468): base conversions, bit operations, DELTA, GESTEP and the error
// function, against Microsoft's examples and error rules. The generated checks: DEC2X then X2DEC is
// the identity over each radix's range, X2Y then Y2X likewise, the bit operations agree with
// BigInt, and erf/erfc agree with 40-digit values. Rerun with ENGINEERING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { erf, erfBetween, erfc } from "../../src/engine/functions/engineering-math.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const ULPS = 4;
const closeRelative = (actual: number, expected: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= ULPS * Number.EPSILON * Math.abs(expected), `${label}: ${actual} vs ${expected}`);

// erf and erfc are each within this many units in the last place of the true value (measured
// against mpmath over the whole range); the alternating series they replaced lost up to 9.
const ERF_ULPS = 4;
const MANTISSA_BITS = 52;
/** The gap between |value| and the next larger double. */
const ulpOf = (value: number): number =>
  value === 0 ? Number.MIN_VALUE : Math.max(2 ** (Math.floor(Math.log2(Math.abs(value))) - MANTISSA_BITS), Number.MIN_VALUE);
const withinUlps = (actual: number, expected: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= ERF_ULPS * ulpOf(expected), `${label}: ${actual} vs ${expected}`);

const EXAMPLE_TOLERANCE = 1e-8;
const closeToExample = (formula: string, expected: number): void => assert.ok(Math.abs(Number(formulaValue(formula)) - expected) < EXAMPLE_TOLERANCE, formula);

describe("base conversions", () => {
  it("answer Microsoft's examples", () => {
    expectAll([
      ["=BIN2DEC(1100100)", 100],
      ["=BIN2DEC(1111111111)", -1],
      ["=BIN2HEX(11111011,4)", "00FB"],
      ["=BIN2HEX(1110)", "E"],
      ["=BIN2HEX(1111111111)", "FFFFFFFFFF"],
      ["=BIN2OCT(1001,3)", "011"],
      ["=BIN2OCT(1100100)", "144"],
      ["=BIN2OCT(1111111111)", "7777777777"],
      ["=DEC2BIN(9,4)", "1001"],
      ["=DEC2BIN(-100)", "1110011100"],
      ["=DEC2HEX(100,4)", "0064"],
      ["=DEC2HEX(-54)", "FFFFFFFFCA"],
      ["=DEC2HEX(28)", "1C"],
      ["=DEC2HEX(64,1)", "#NUM!"],
      ["=DEC2OCT(58,3)", "072"],
      ["=DEC2OCT(-100)", "7777777634"],
      ['=HEX2BIN("F",8)', "00001111"],
      ['=HEX2BIN("B7")', "10110111"],
      ['=HEX2BIN("FFFFFFFFFF")', "1111111111"],
      ['=HEX2DEC("A5")', 165],
      ['=HEX2DEC("FFFFFFFF5B")', -165],
      ['=HEX2DEC("3DA408B9")', 1034160313],
      ['=HEX2OCT("F",3)', "017"],
      ['=HEX2OCT("3B4E")', "35516"],
      ['=HEX2OCT("FFFFFFFF00")', "7777777400"],
      ["=OCT2BIN(3,3)", "011"],
      ["=OCT2BIN(7777777000)", "1000000000"],
      ["=OCT2DEC(54)", 44],
      ["=OCT2DEC(7777777533)", -165],
      ["=OCT2HEX(100,4)", "0040"],
      ["=OCT2HEX(7777777533)", "FFFFFFFF5B"],
    ]);
  });
});

describe("base conversions", () => {
  it("are #NUM! for digits outside the radix, more than 10 characters, or a value the target cannot hold", () => {
    expectAll([
      ['=BIN2DEC("12")', "#NUM!"],
      ["=BIN2DEC(11111111111)", "#NUM!"],
      ['=HEX2DEC("G")', "#NUM!"],
      ["=OCT2DEC(8)", "#NUM!"],
      ["=DEC2BIN(512)", "#NUM!"],
      ["=DEC2BIN(-513)", "#NUM!"],
      ["=DEC2OCT(536870912)", "#NUM!"],
      ["=DEC2HEX(549755813888)", "#NUM!"],
      ["=DEC2HEX(-549755813889)", "#NUM!"],
      ['=HEX2BIN("200")', "#NUM!"],
      ['=HEX2BIN("FFFFFFFDFF")', "#NUM!"],
      ['=HEX2OCT("20000000")', "#NUM!"],
      ["=OCT2BIN(1000)", "#NUM!"],
      ["=OCT2BIN(7777776777)", "#NUM!"],
    ]);
  });

  it("read places as Excel does: truncated, 1 to 10 and nonnumeric #VALUE! for every value, its length ignored for a negative one", () => {
    expectAll([
      ["=DEC2BIN(9,4.9)", "1001"],
      ["=DEC2BIN(9,3)", "#NUM!"],
      ["=DEC2BIN(1,0)", "#NUM!"],
      ["=DEC2BIN(1,-1)", "#NUM!"],
      ["=DEC2BIN(1,10)", "0000000001"],
      ["=DEC2BIN(1,11)", "#NUM!"],
      ["=DEC2BIN(-1,2)", "1111111111"],
      ["=DEC2BIN(-1,11)", "#NUM!"],
      ["=DEC2BIN(-1,0)", "#NUM!"],
      ['=DEC2BIN(-1,"x")', "#VALUE!"],
      ["=BIN2OCT(1111111111,11)", "#NUM!"],
      ["=DEC2BIN(1,)", "1"],
      ['=DEC2BIN(1,"x")', "#VALUE!"],
      ['=BIN2HEX(1,"x")', "#VALUE!"],
    ]);
  });
});

describe("base conversions", () => {
  it("read a decimal number strictly and digits as text", () => {
    expectAll([
      ["=DEC2BIN(9.9)", "1001"],
      ["=DEC2BIN(-1.5)", "1111111111"],
      ['=DEC2BIN("9")', "1001"],
      ['=DEC2BIN("x")', "#VALUE!"],
      ["=DEC2BIN(TRUE)", "#VALUE!"],
      ["=BIN2DEC(TRUE)", "#VALUE!"],
      ['=HEX2DEC("ff")', 255],
      ['=HEX2DEC("")', 0],
      ["=BIN2DEC(1/0)", "#DIV/0!"],
      ["=DEC2BIN(NA())", "#N/A"],
    ]);
  });

  it("go element by element over an array, and read a cell's digits", () => {
    assert.deepEqual(spilledBeside("=DEC2BIN(A1:A2)", [[5], [6]]), [["101"], ["110"]]);
    assert.equal(valueBelow([["1010"]], "=BIN2DEC(A1)"), 10);
    assert.equal(valueBelow([[""]], "=BIN2DEC(A1)"), 0);
  });
});

const BITS_FIELD = 48;
const LONGEST_SHIFT = 53;

/** Excel's BITLSHIFT of `value` by `shift` places: 0 stays 0; past 53 places #NUM!; a left shift past the
 *  48-bit field leaves 0; otherwise the shifted value, #NUM! when it leaves the field. */
function excelShift(value: bigint, shift: number): number | string {
  if (value === 0n) return 0;
  if (Math.abs(shift) > LONGEST_SHIFT) return "#NUM!";
  if (shift > BITS_FIELD) return 0;
  const shifted = shift >= 0 ? value << BigInt(shift) : value >> BigInt(-shift);
  return shifted < 1n << BigInt(BITS_FIELD) ? Number(shifted) : "#NUM!";
}

describe("bit operations", () => {
  it("answer Microsoft's examples", () => {
    expectAll([
      ["=BITAND(1,5)", 1],
      ["=BITAND(13,25)", 9],
      ["=BITOR(23,10)", 31],
      ["=BITXOR(5,3)", 6],
      ["=BITLSHIFT(4,2)", 16],
      ["=BITRSHIFT(13,2)", 3],
      ["=BITLSHIFT(13,-2)", 3],
      ["=BITRSHIFT(4,-2)", 16],
    ]);
  });

  it("are #NUM! outside 0 to 2^48−1, for a fraction, or a shift past 53; #VALUE! for text", () => {
    expectAll([
      ["=BITAND(-1,1)", "#NUM!"],
      ["=BITAND(1.5,1)", "#NUM!"],
      ["=BITOR(2^48,1)", "#NUM!"],
      ["=BITXOR(2^48-1,0)", 2 ** 48 - 1],
      ["=BITLSHIFT(1,54)", "#NUM!"],
      ["=BITRSHIFT(1,-54)", "#NUM!"],
      ["=BITLSHIFT(2^47,1)", "#NUM!"],
      ["=BITRSHIFT(2^47,53)", 0],
      ['=BITAND("a",1)', "#VALUE!"],
      ['=BITAND("",1)', "#VALUE!"],
    ]);
  });

  it("read a logical as 1 or 0, written or from a cell, and a blank cell as 0 (Excel's built-in reading)", () => {
    expectAll([
      ["=BITAND(TRUE,1)", 1],
      ["=BITOR(FALSE,2)", 2],
      ["=BITXOR(TRUE,TRUE)", 0],
      ["=BITLSHIFT(TRUE,8)", 256],
      ["=BITRSHIFT(256,TRUE)", 128],
    ]);
    assert.equal(valueBelow([[true], [4]], "=BITOR(A1,A2)"), 5);
    assert.equal(valueBelow([[""], [4]], "=BITOR(A1,A2)"), 4);
    assert.equal(valueBelow([['=""'], ["=NA()"]], "=BITAND(A1,A2)"), "#VALUE!");
  });

  it("shift 0 to 0 by any amount, and leave 0 for a left shift past the 48-bit field (Excel)", () => {
    expectAll([
      ["=BITLSHIFT(0,60)", 0],
      ["=BITRSHIFT(0,-1000)", 0],
      ["=BITLSHIFT(1,48)", "#NUM!"],
      ["=BITLSHIFT(1,49)", 0],
      ["=BITLSHIFT(2^48-1,53)", 0],
      ["=BITRSHIFT(1,-53)", 0],
      ["=BITLSHIFT(1,54)", "#NUM!"],
      ["=BITLSHIFT(-1,0)", "#NUM!"],
      ["=BITLSHIFT(0.5,60)", "#NUM!"],
    ]);
  });
});

describe("DELTA and GESTEP", () => {
  it("answer Microsoft's examples, the second argument 0 when left out", () => {
    expectAll([
      ["=DELTA(5,4)", 0],
      ["=DELTA(5,5)", 1],
      ["=DELTA(0.5,0)", 0],
      ["=DELTA(0)", 1],
      ["=GESTEP(5,4)", 1],
      ["=GESTEP(5,5)", 1],
      ["=GESTEP(-4,-5)", 1],
      ["=GESTEP(-1)", 0],
      ['=DELTA("a",1)', "#VALUE!"],
      ["=GESTEP(TRUE)", "#VALUE!"],
    ]);
  });
});

// erf and erfc at x, to 20 digits (mpmath, 40-digit working precision).
const ERF_REFERENCE: readonly (readonly [number, number, number])[] = [
  [1e-300, 1.1283791670955126e-300, 1],
  [1e-8, 1.1283791670955126e-8, 0.9999999887162083],
  [0.1, 0.1124629160182849, 0.8875370839817152],
  [0.5, 0.5204998778130465, 0.4795001221869535],
  [0.745, 0.7079289200957377, 0.29207107990426234],
  [1, 0.8427007929497149, 0.15729920705028513],
  [2, 0.9953222650189527, 0.004677734981047266],
  [3.5, 0.9999992569016276, 7.430983723414128e-7],
  [5, 0.9999999999984626, 1.537459794428035e-12],
  [6, 1.0, 2.1519736712498913e-17],
  [10, 1, 2.088487583762545e-45],
  [26, 1, 5.663192408856143e-296],
  [-0.3, -0.32862675945912745, 1.3286267594591274],
  [-2, -0.9953222650189527, 1.9953222650189528],
];

// Where the alternating Taylor series lost the most digits (mpmath, 50-digit working precision).
const SERIES_LOSS_REFERENCE: readonly (readonly [number, number, number])[] = [
  [-1.0273575084283948, -0.8537492903902201, 1.8537492903902202],
  [-1.1445051445533265, -0.8944611971826426, 1.8944611971826426],
  [1.2059216273020847, 0.911885877079172, 0.08811412292082801],
  [0.6603639438595406, 0.6496422747380677, 0.3503577252619323],
  [0.7265713366948949, 0.695827639632429, 0.30417236036757095],
];
// The x where seed 579474's erf + erfc missed 1 by more than 2 EPSILON (#489).
const SEED_579474_X = -1.0273575084283948;

describe("ERF and ERFC", () => {
  it("answer Microsoft's examples", () => {
    closeToExample("=ERF(0.745)", 0.70792892);
    closeToExample("=ERF(1)", 0.84270079);
    closeToExample("=ERF.PRECISE(0.745)", 0.70792892);
    closeToExample("=ERFC(1)", 0.15729921);
    closeToExample("=ERFC.PRECISE(1)", 0.15729921);
    closeToExample("=ERF(0,1)", 0.84270079);
  });

  it("keep every digit near 0 and in the tails", () => {
    ERF_REFERENCE.forEach(([x, erfValue, erfcValue]) => {
      closeRelative(erf(x), erfValue, `erf(${x})`);
      closeRelative(erfc(x), erfcValue, `erfc(${x})`);
    });
  });

  it("stay within a few units in the last place where a series of alternating terms would cancel", () => {
    SERIES_LOSS_REFERENCE.forEach(([x, erfValue, erfcValue]) => {
      withinUlps(erf(x), erfValue, `erf(${x})`);
      withinUlps(erfc(x), erfcValue, `erfc(${x})`);
    });
    assert.ok(Math.abs(erf(SEED_579474_X) + erfc(SEED_579474_X) - 1) <= 2 * Number.EPSILON, "erf + erfc at seed 579474's x");
  });

  it("take the difference of two bounds on one side from the tails, so it keeps its digits", () => {
    closeRelative(erfBetween(5, 6), 1.5374382746913223e-12, "erf(6) − erf(5)");
    closeRelative(erfBetween(-6, -5), 1.5374382746913223e-12, "erf(−5) − erf(−6)");
    closeRelative(erfBetween(3, 3.5), 2.1347398626244027e-5, "erf(3.5) − erf(3)");
    closeRelative(erfBetween(10, 11), 2.0884875823216785e-45, "erf(11) − erf(10)");
    closeRelative(erfBetween(-1, 2), 1.8380230579686676, "erf(2) − erf(−1)");
    closeRelative(Number(formulaValue("=ERF(5,6)")), 1.5374382746913223e-12, "=ERF(5,6)");
  });

  it("are #VALUE! for text and a logical value", () => {
    expectAll([
      ['=ERF("a")', "#VALUE!"],
      ['=ERF(1,"a")', "#VALUE!"],
      ["=ERFC(TRUE)", "#VALUE!"],
    ]);
  });
});

const baseSeed = Number(process.env["ENGINEERING_SEED"] ?? Date.now() % 1_000_000);

const RADIX_RANGES: readonly (readonly [string, number])[] = [
  ["BIN", 2 ** 9],
  ["OCT", 2 ** 29],
  ["HEX", 2 ** 39],
];

/** A whole number in [−half, half). */
const signedIn = (random: Random, half: number): number => Math.floor(random() * 2 * half) - half;

describe(`generated (seed ${baseSeed})`, () => {
  it("DEC2X then X2DEC is the identity over X's range", () => {
    const random = seededRandom(baseSeed);
    RADIX_RANGES.forEach(([name, half]) => {
      Array.from({ length: 60 }, () => signedIn(random, half)).forEach((value) => {
        const formula = `=${name}2DEC(DEC2${name}(${value}))`;
        assert.equal(formulaValue(formula), value, `seed ${baseSeed}: ${formula}`);
      });
    });
  });

  it("X2Y then Y2X is the identity where Y holds the value", () => {
    const random = seededRandom(baseSeed + 1);
    RADIX_RANGES.forEach(([from, fromHalf]) =>
      RADIX_RANGES.filter(([to]) => to !== from).forEach(([to, toHalf]) => {
        const value = signedIn(random, Math.min(fromHalf, toHalf));
        const formula = `=${to}2${from}(${from}2${to}(DEC2${from}(${value})))`;
        assert.equal(formulaValue(`=${from}2DEC(${formula.slice(1)})`), value, `seed ${baseSeed}: ${formula}`);
      }),
    );
  });

  it("the bit operations agree with BigInt", () => {
    const random = seededRandom(baseSeed + 2);
    const bitsValue = (): number => (random() < 0.1 ? 0 : Math.floor(random() * 2 ** Math.ceil(random() * 48)));
    Array.from({ length: 200 }).forEach(() => {
      const [left, right, shift] = [bitsValue(), bitsValue(), Math.floor(random() * 121) - 60];
      const [a, b] = [BigInt(left), BigInt(right)];
      assert.equal(formulaValue(`=BITAND(${left},${right})`), Number(a & b), `seed ${baseSeed}: BITAND(${left},${right})`);
      assert.equal(formulaValue(`=BITOR(${left},${right})`), Number(a | b), `seed ${baseSeed}: BITOR(${left},${right})`);
      assert.equal(formulaValue(`=BITXOR(${left},${right})`), Number(a ^ b), `seed ${baseSeed}: BITXOR(${left},${right})`);
      assert.equal(formulaValue(`=BITLSHIFT(${left},${shift})`), excelShift(a, shift), `seed ${baseSeed}: BITLSHIFT(${left},${shift})`);
      assert.equal(formulaValue(`=BITRSHIFT(${left},${-shift})`), excelShift(a, shift), `seed ${baseSeed}: BITRSHIFT(${left},${-shift})`);
      [true, false].forEach((logical) => {
        assert.equal(
          formulaValue(`=BITXOR(${String(logical).toUpperCase()},${right})`),
          Number(BigInt(Number(logical)) ^ b),
          `seed ${baseSeed}: BITXOR(${String(logical)},${right})`,
        );
      });
    });
  });

  it("erf is odd, and erf + erfc is 1", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: 200 }, () => (random() - 0.5) * 12).forEach((x) => {
      assert.equal(erf(-x), -erf(x), `seed ${baseSeed}: erf(${x})`);
      // Each term within ERF_ULPS of its own size, plus the rounding of their sum.
      const sum = erf(x) + erfc(x);
      const tolerance = ERF_ULPS * (ulpOf(erf(x)) + ulpOf(erfc(x))) + ulpOf(sum);
      assert.ok(Math.abs(sum - 1) <= tolerance, `seed ${baseSeed}: erf + erfc at ${x}`);
    });
  });
});
