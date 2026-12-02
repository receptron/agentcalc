// Engineering functions (#468): base conversions, bit operations, DELTA, GESTEP and the error
// function, against Microsoft's examples and error rules. The generated checks: DEC2X then X2DEC is
// the identity over each radix's range, X2Y then Y2X likewise, the bit operations agree with
// BigInt, and erf/erfc agree with 40-digit values. Rerun with ENGINEERING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { erf, erfBetween, erfc } from "../../src/engine/functions/engineering-math.ts";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const ULPS = 4;
const closeRelative = (actual: number, expected: number, label: string): void =>
  assert.ok(Math.abs(actual - expected) <= ULPS * Number.EPSILON * Math.abs(expected), `${label}: ${actual} vs ${expected}`);

const expectAll = (cases: readonly (readonly [string, unknown])[]): void =>
  cases.forEach(([formula, expected]) => assert.equal(formulaValue(formula), expected, formula));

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

  it("are #NUM! outside 0 to 2^48−1, for a fraction, or a shift past 53; #VALUE! for text or a logical value", () => {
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
      ["=BITAND(TRUE,1)", "#VALUE!"],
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
  [1e-300, 1.1283791670955125739e-300, 1],
  [1e-8, 1.1283791670955125363e-8, 0.99999998871620832904],
  [0.1, 0.1124629160182848922, 0.8875370839817151078],
  [0.5, 0.52049987781304653768, 0.47950012218695346232],
  [0.745, 0.70792892009573768414, 0.29207107990426231586],
  [1, 0.84270079294971486934, 0.15729920705028513066],
  [2, 0.99532226501895273416, 0.0046777349810472658379],
  [3.5, 0.99999925690162765859, 7.4309837234141274552e-7],
  [5, 0.99999999999846254021, 1.5374597944280348502e-12],
  [6, 0.99999999999999997848, 2.1519736712498913117e-17],
  [10, 1, 2.088487583762544757e-45],
  [26, 1, 5.6631924088561428465e-296],
  [-0.3, -0.32862675945912742764, 1.3286267594591274276],
  [-2, -0.99532226501895273416, 1.9953222650189527342],
];

describe("ERF and ERFC", () => {
  it("answer Microsoft's examples", () => {
    const close = (formula: string, expected: number): void => assert.ok(Math.abs(Number(formulaValue(formula)) - expected) < 1e-8, formula);
    close("=ERF(0.745)", 0.70792892);
    close("=ERF(1)", 0.84270079);
    close("=ERF.PRECISE(0.745)", 0.70792892);
    close("=ERFC(1)", 0.15729921);
    close("=ERFC.PRECISE(1)", 0.15729921);
    close("=ERF(0,1)", 0.84270079);
  });

  it("keep every digit near 0 and in the tails", () => {
    ERF_REFERENCE.forEach(([x, erfValue, erfcValue]) => {
      closeRelative(erf(x), erfValue, `erf(${x})`);
      closeRelative(erfc(x), erfcValue, `erfc(${x})`);
    });
  });

  it("take the difference of two bounds on one side from the tails, so it keeps its digits", () => {
    closeRelative(erfBetween(5, 6), 1.5374382746913223513e-12, "erf(6) − erf(5)");
    closeRelative(erfBetween(-6, -5), 1.5374382746913223513e-12, "erf(−5) − erf(−6)");
    closeRelative(erfBetween(3, 3.5), 0.000021347398626244028627, "erf(3.5) − erf(3)");
    closeRelative(erfBetween(10, 11), 2.088487582321678619057e-45, "erf(11) − erf(10)");
    closeRelative(erfBetween(-1, 2), 1.8380230579686676035, "erf(2) − erf(−1)");
    closeRelative(Number(formulaValue("=ERF(5,6)")), 1.5374382746913223513e-12, "=ERF(5,6)");
  });

  it("are #VALUE! for text and a logical value", () => {
    expectAll([
      ['=ERF("a")', "#VALUE!"],
      ['=ERF(1,"a")', "#VALUE!"],
      ["=ERFC(TRUE)", "#VALUE!"],
    ]);
  });
});

const baseSeed = Number(process.env.ENGINEERING_SEED ?? Date.now() % 1_000_000);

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
    const bitsValue = (): number => Math.floor(random() * 2 ** 48);
    Array.from({ length: 100 }).forEach(() => {
      const [left, right, shift] = [bitsValue(), bitsValue(), Math.floor(random() * 107) - 53];
      const [a, b] = [BigInt(left), BigInt(right)];
      assert.equal(formulaValue(`=BITAND(${left},${right})`), Number(a & b), `seed ${baseSeed}: BITAND(${left},${right})`);
      assert.equal(formulaValue(`=BITOR(${left},${right})`), Number(a | b), `seed ${baseSeed}: BITOR(${left},${right})`);
      assert.equal(formulaValue(`=BITXOR(${left},${right})`), Number(a ^ b), `seed ${baseSeed}: BITXOR(${left},${right})`);
      const shifted = shift >= 0 ? a << BigInt(shift) : a >> BigInt(-shift);
      const expected = shifted <= BigInt(2 ** 48 - 1) ? Number(shifted) : "#NUM!";
      assert.equal(formulaValue(`=BITLSHIFT(${left},${shift})`), expected, `seed ${baseSeed}: BITLSHIFT(${left},${shift})`);
    });
  });

  it("erf is odd, and erf + erfc is 1", () => {
    const random = seededRandom(baseSeed + 3);
    Array.from({ length: 200 }, () => (random() - 0.5) * 12).forEach((x) => {
      assert.equal(erf(-x), -erf(x), `seed ${baseSeed}: erf(${x})`);
      assert.ok(Math.abs(erf(x) + erfc(x) - 1) <= 2 * Number.EPSILON, `seed ${baseSeed}: erf + erfc at ${x}`);
    });
  });
});
