// Complex numbers (#468): COMPLEX and the IM* functions against Microsoft's examples, the text forms
// Excel reads and writes, and the error rules. The generated checks: COMPLEX then IMREAL/IMAGINARY
// gives the parts back, IMDIV(IMPRODUCT(a,b),b) is a, and IMEXP(IMLN(z)) is z.
// Rerun with COMPLEX_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { log, power, squareRoot, tan, writeComplex } from "../../src/engine/functions/complex-math.ts";
import type { Complex } from "../../src/engine/functions/complexNumber.ts";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { numberFromText } from "../../src/engine/numericCoercion.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

/** `text` read as a complex number: its parts and suffix, or null. */
const read = (text: string): readonly [number, number, string | null] | null => {
  const parsed = parseComplex(text, (part) => numberFromText(part, false));
  return parsed === null ? null : [parsed.value.re, parsed.value.im, parsed.suffix];
};

const writtenOf = (value: Complex | null): string => (value === null ? "null" : writeComplex(value, "i"));

describe("complex-number functions", () => {
  it("answer Microsoft's examples", () => {
    expectAll([
      ['=IMABS("5+12i")', 13],
      ['=IMAGINARY("3+4i")', 4],
      ['=IMAGINARY("0-j")', -1],
      ["=IMAGINARY(4)", 0],
      ['=IMCONJUGATE("3+4i")', "3-4i"],
      ['=IMCOS("1+i")', "0.833730025131149-0.988897705762865i"],
      ['=IMCOSH("4+3i")', "-27.0349456030742+3.85115333481178i"],
      ['=IMCSC("4+3i")', "-0.0754898329158637+0.0648774713706355i"],
      ['=IMCSCH("4+3i")', "-0.036275889628626-0.0051744731840194i"],
      ['=IMDIV("-238+240i","10+24i")', "5+12i"],
      ['=IMEXP("1+i")', "1.46869393991589+2.28735528717884i"],
      ['=IMLN("3+4i")', "1.6094379124341+0.927295218001612i"],
      ['=IMLOG10("3+4i")', "0.698970004336019+0.402719196273373i"],
      ['=IMLOG2("3+4i")', "2.32192809488736+1.33780421245098i"],
      ['=IMPOWER("2+3i",3)', "-46+9.00000000000001i"],
      ['=IMPRODUCT("3+4i","5-3i")', "27+11i"],
      ['=IMPRODUCT("1+2i",30)', "30+60i"],
      ['=IMREAL("6-9i")', 6],
      ['=IMSECH("4+3i")', "-0.0362534969158689-0.00516434460775318i"],
      ['=IMSIN("4+3i")', "-7.61923172032141-6.548120040911i"],
      ['=IMSQRT("1+i")', "1.09868411346781+0.455089860562227i"],
      ['=IMSUB("13+4i","5+3i")', "8+i"],
      ['=IMSUM("3+4i","5-3i")', "8+i"],
      ['=IMTAN("4+3i")', "0.00490825806749606+1.00070953606723i"],
      ["=COMPLEX(3,4)", "3+4i"],
      ['=COMPLEX(3,4,"j")', "3+4j"],
      ["=COMPLEX(0,1)", "i"],
      ["=COMPLEX(1,0)", "1"],
    ]);
    assert.ok(Math.abs(Number(formulaValue('=IMARGUMENT("3+4i")')) - 0.92729522) < 1e-8);
  });

  it("answer the exact value where Microsoft's page shows another last digit or sign", () => {
    // 50-digit mpmath: cot(4+3i) = 0.0049011823943044734 − 0.99926692780590154i (the page: …045),
    // sec(4+3i) = −0.065294027857947046 − … (the page: …471), sinh(4+3i) = −27.016… + 3.8537…i
    // (the page shows the imaginary part's sign as minus).
    expectAll([
      ['=IMCOT("4+3i")', "0.00490118239430447-0.999266927805902i"],
      ['=IMSEC("4+3i")', "-0.065294027857947-0.0752249603027732i"],
      ['=IMSINH("4+3i")', "-27.0168132580039+3.85373803791938i"],
    ]);
  });
});

describe("complex-number functions", () => {
  it("read the text forms Excel reads, and #NUM! for any other text", () => {
    assert.deepEqual(read("3+4i"), [3, 4, "i"]);
    assert.deepEqual(read("-3-4j"), [-3, -4, "j"]);
    assert.deepEqual(read("+3+i"), [3, 1, "i"]);
    assert.deepEqual(read("4i"), [0, 4, "i"]);
    assert.deepEqual(read("i"), [0, 1, "i"]);
    assert.deepEqual(read("-j"), [0, -1, "j"]);
    assert.deepEqual(read(".5i"), [0, 0.5, "i"]);
    assert.deepEqual(read("1E3+2.5i"), [1000, 2.5, "i"]);
    assert.deepEqual(read("1e+5i"), [0, 100000, "i"]);
    assert.deepEqual(read("1e-3-2e2j"), [0.001, -200, "j"]);
    assert.deepEqual(read("7"), [7, 0, null]);
    assert.deepEqual(read("3 + 4i"), [3, 4, "i"]);
    ["3+4", "i3", "3+4I", "abc", "1+2i+3", "3+4ij", "++3i", "1e999i", "e5i"].forEach((text) => assert.equal(read(text), null, text));
    expectAll([
      ['=IMREAL("3+4")', "#NUM!"],
      ['=IMREAL("3+4I")', "#NUM!"],
      ['=IMABS("1e999")', "#NUM!"],
    ]);
  });

  it("write each part as General writes a number", () => {
    assert.equal(writeComplex({ re: 0, im: 0 }, "i"), "0");
    assert.equal(writeComplex({ re: -0, im: -1 }, "j"), "-j");
    assert.equal(writeComplex({ re: 1e21, im: 1e-7 }, "i"), "1E+21+1E-07i");
    assert.equal(writeComplex({ re: 0.1 + 0.2, im: -2.5 }, "i"), "0.3-2.5i");
    assert.equal(writeComplex({ re: 2, im: 0.9999999999999999 }, "i"), "2+i");
    expectAll([
      ["=COMPLEX(0,0)", "0"],
      ["=COMPLEX(-1,-1)", "-1-i"],
      ['=COMPLEX("2","3")', "2+3i"],
      ['=COMPLEX(2,3,"")', "2+3i"],
    ]);
  });
});

describe("complex-number functions", () => {
  it("refuse what Microsoft's pages refuse", () => {
    expectAll([
      ['=COMPLEX(1,1,"k")', "#VALUE!"],
      ['=COMPLEX(1,1,"I")', "#VALUE!"],
      ['=COMPLEX("a",1)', "#VALUE!"],
      ["=COMPLEX(TRUE,1)", "#VALUE!"],
      ["=IMREAL(TRUE)", "#VALUE!"],
      ['=IMSUM("1+i","1+j")', "#VALUE!"],
      ['=IMDIV("1","0")', "#NUM!"],
      ["=IMLN(0)", "#NUM!"],
      ["=IMLOG10(0)", "#NUM!"],
      ["=IMARGUMENT(0)", "#DIV/0!"],
      ["=IMPOWER(0,0)", "#NUM!"],
      ["=IMPOWER(0,-1)", "#NUM!"],
      ['=IMPOWER("1+i","x")', "#VALUE!"],
      ["=IMCSC(0)", "#NUM!"],
      ['=IMEXP("1000")', "#NUM!"],
      ["=IMREAL(NA())", "#N/A"],
      ['=IMCOSH("1000")', "#NUM!"],
    ]);
  });

  it("answer a reciprocal whose denominator is past the largest number: 0 with its sign below the smallest normal number", () => {
    // sech(1000+i) is about 5.5E-435 − 8.5E-435i; sech(710.5+i) is subnormal, which Excel writes as 0 (COMPLEX(1,0-EXP(-720)) is "1-0i").
    expectAll([
      ['=IMSECH("1000+i")', "0"],
      ['=IMCSCH("-1000+i")', "0"],
      ['=IMSEC("1+1000i")', "0"],
      ['=IMCSC("1-1000i")', "0"],
      ['=IMSECH("700+i")', "1.06544119434148E-304-1.65932634623297E-304i"],
      ['=IMSECH("710.5+i")', "0-0i"],
      ['=IMCSCH("-710.5+i")', "-0-0i"],
      ['=IMSEC("1+710.5i")', "0+0i"],
      ['=IMCSC("1-710.5i")', "0+0i"],
    ]);
  });
});

describe("complex-number functions", () => {
  it("answer the number where a step on the way passes the largest or smallest number (50-digit mpmath, to 15 digits)", () => {
    expectAll([
      ['=IMDIV(1,"1E-307")', "1E+307"],
      // Text below the smallest normal number reads as 0, as VALUE reads it.
      ['=IMDIV(1,"1E-308")', "#NUM!"],
      // COMPLEX writes the subnormal 1E-308 as 0, so these divide by 0.
      ["=IMDIV(1,COMPLEX(1E-308,1E-308))", "#NUM!"],
      ["=IMCSC(1E-308)", "1E+308"],
      ["=IMCSCH(1E-308)", "1E+308"],
      ["=IMCOT(1E-308)", "1E+308"],
      ["=IMCOT(COMPLEX(1E-308,1E-308))", "#NUM!"],
      ['=IMCOS("1+710.5i")', "9.95030097923166E+307-1.54966756076966E+308i"],
      ['=IMSIN("1+710.5i")', "1.54966756076966E+308+9.95030097923166E+307i"],
      ['=IMCOSH("710.5+i")', "9.95030097923166E+307+1.54966756076966E+308i"],
      ['=IMSINH("710.5+i")', "9.95030097923166E+307+1.54966756076966E+308i"],
      // Past 2^27 the circular part is refused, as TAN(1.7E+308) is.
      ["=IMTAN(1.7E+308)", "#NUM!"],
      ["=IMCOT(1.7E+308)", "#NUM!"],
      // A part written past 1E+308 is text VALUE does not read, as Excel's IMABS("1E+308+1E+308i") is #NUM!.
      ["=IMTAN(COMPLEX(1.7E+308,1))", "#NUM!"],
      ["=IMLN(COMPLEX(1.7E+308,1.7E+308))", "#NUM!"],
    ]);
    const LARGE = 1.7e308;
    // Excel forms |z|² as x·x + y·y, which overflows here, and takes no circular part past 2^27.
    assert.equal(writtenOf(tan({ re: LARGE, im: 1 })), "null");
    assert.equal(writtenOf(log({ re: LARGE, im: LARGE })), "null");
    assert.equal(writtenOf(squareRoot({ re: -LARGE, im: LARGE })), "null");
    assert.equal(writtenOf(power({ re: LARGE, im: LARGE }, 0.5)), "null");
    assert.equal(writtenOf(log({ re: LARGE, im: 0 })), "709.726836893228");
  });
});

describe("complex-number functions", () => {
  it("never answer #ERROR! however large or small the parts", () => {
    const PARTS = ["0", "5E-324", "1E-320", "1E-308", "1", "710.5", "1000", "1.7E+308", "-1.7E+308", "1.7976931348623157E+308"];
    const ONE_ARGUMENT_FUNCTIONS = [
      "IMABS",
      "IMARGUMENT",
      "IMCOS",
      "IMCOSH",
      "IMCOT",
      "IMCSC",
      "IMCSCH",
      "IMEXP",
      "IMLN",
      "IMLOG10",
      "IMLOG2",
      "IMSEC",
      "IMSECH",
      "IMSIN",
      "IMSINH",
      "IMSQRT",
      "IMTAN",
    ];
    const complexes = PARTS.flatMap((re) => PARTS.map((im) => `COMPLEX(${re},${im})`));
    const formulas = [
      ...ONE_ARGUMENT_FUNCTIONS.flatMap((name) => complexes.map((z) => `=${name}(${z})`)),
      ...complexes.flatMap((z) => [`=IMPOWER(${z},0.5)`, `=IMPOWER(${z},-2)`, `=IMDIV(1,${z})`, `=IMDIV(${z},COMPLEX(1E-308,1))`]),
    ];
    formulas.forEach((formula) => assert.ok(!["#ERROR!", "#VALUE!", "#N/A"].includes(String(formulaValue(formula))), formula));
  });

  it("keep the inputs' suffix, and read empty text and a blank cell as 0", () => {
    expectAll([
      ['=IMSUM("1+j","2")', "3+j"],
      ['=IMDIV("4j","2")', "2j"],
      ['=IMPOWER("j",2)', "-1+1.22464679914735E-16j"],
      ['=IMREAL("")', 0],
      ["=IMPOWER(0,2)", "0"],
    ]);
    assert.equal(valueBelow([[""]], "=IMABS(A1)"), 0);
  });
});

describe("complex-number functions", () => {
  it("IMSUM and IMPRODUCT read ranges and arrays, a blank cell as 0, and refuse a union", () => {
    const rows: (string | number)[][] = [["1+i"], [""], ["2-3i"], [4]];
    assert.equal(valueBelow(rows, "=IMSUM(A1:A4)"), "7-2i");
    assert.equal(valueBelow(rows, "=IMPRODUCT(A1:A4)"), "0");
    assert.equal(valueBelow(rows, "=IMPRODUCT(A1,A3:A4)"), "20-4i");
    assert.equal(valueBelow(rows, "=IMPRODUCT(A2,A1)"), "0");
    assert.equal(formulaValue('=IMSUM({"1+i","2";"3i",4})'), "7+4i");
    assert.equal(formulaValue('=IMPRODUCT({"i","i"},2)'), "-2");
    assert.equal(formulaValue('=IMPRODUCT({"1+i","";"2+i",3})'), "3+9i");
    assert.equal(valueBelow(rows, "=IMSUM((A1,A3:A4))"), "#VALUE!");
    assert.equal(valueBelow(rows, "=IMPRODUCT((A1,A3:A4))"), "#VALUE!");
  });

  it("answer #NUM! for suffixes that mix in IMSUB and IMDIV, and #VALUE! for an IMPRODUCT that overflows", () => {
    expectAll([
      ['=IMSUB("1+i","1+j")', "#NUM!"],
      ['=IMDIV("1+i","1-j")', "#NUM!"],
      ['=IMPRODUCT("1+i","1+j")', "#VALUE!"],
      ['=IMPRODUCT("1E+200+1E+200i","1E+200+1E+200i")', "#VALUE!"],
      ["=IMSUM(1E+308,1E+308)", "#NUM!"],
    ]);
  });

  it("go element by element over an array, IMSUM and IMPRODUCT aside", () => {
    assert.deepEqual(spilledBeside('=IMREAL({"1+i","2-3i"})', [[""]]), [[1, 2]]);
    assert.deepEqual(spilledBeside("=COMPLEX({1;2},3)", [[""]]), [["1+3i"], ["2+3i"]]);
  });
});

const baseSeed = Number(process.env["COMPLEX_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 200;
const ROUND_TRIP_TOLERANCE = 1e-12;

/** A part with at most 15 significant digits, so General writes it exactly. */
const randomPart = (random: Random): number => {
  const digits = Math.floor(random() * 1e6) - 5e5;
  return Number((digits * 10 ** (Math.floor(random() * 12) - 6)).toPrecision(15));
};

const complexText = (re: number, im: number): string => String(formulaValue(`=COMPLEX(${re},${im})`));

/** The two parts of a complex number written in a formula's answer. */
const parts = (text: string): [number, number] => [Number(formulaValue(`=IMREAL("${text}")`)), Number(formulaValue(`=IMAGINARY("${text}")`))];

const near = (actual: readonly number[], expected: readonly number[]): boolean => {
  const scale = Math.max(...expected.map(Math.abs), Number.MIN_VALUE);
  return actual.every((value, index) => Math.abs(value - (expected[index] ?? 0)) <= ROUND_TRIP_TOLERANCE * scale);
};

describe(`complex-number round trips on generated numbers (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const cases = Array.from({ length: GENERATED }, (): [number, number, number, number] => [
    randomPart(random),
    randomPart(random),
    randomPart(random),
    randomPart(random),
  ]);

  it("COMPLEX then IMREAL and IMAGINARY give the parts back", () => {
    cases.forEach(([re, im]) => assert.deepEqual(parts(complexText(re, im)), [re, im], `seed ${baseSeed}: COMPLEX(${re},${im})`));
  });

  it("IMDIV(IMPRODUCT(a,b),b) is a", () => {
    cases
      .filter(([, , c, d]) => c !== 0 || d !== 0)
      .forEach(([re, im, c, d]) => {
        const [a, b] = [complexText(re, im), complexText(c, d)];
        const back = String(formulaValue(`=IMDIV(IMPRODUCT("${a}","${b}"),"${b}")`));
        assert.ok(near(parts(back), [re, im]), `seed ${baseSeed}: a=${a}, b=${b} gave ${back}`);
      });
  });

  it("IMEXP(IMLN(z)) is z", () => {
    cases
      .filter(([re, im]) => re !== 0 || im !== 0)
      .forEach(([re, im]) => {
        const z = complexText(re, im);
        const back = String(formulaValue(`=IMEXP(IMLN("${z}"))`));
        assert.ok(near(parts(back), [re, im]), `seed ${baseSeed}: z=${z} gave ${back}`);
      });
  });
});
