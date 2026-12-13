// IMLOG, IMTANH and IMCOTH, from Google Sheets: Google's documented examples
// (https://support.google.com/docs/answer/9366486, /9366655, /9366256), the argument rules the
// other IM* functions follow, and generated checks against tanh z = (e^2z − 1)/(e^2z + 1) worked
// out here and against identities with the existing functions. Rerun with COMPLEX_SHEETS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { expectAll, formulaValue } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

describe("IMLOG, IMTANH and IMCOTH", () => {
  it("answer Google's documented examples", () => {
    expectAll([
      ['=IMLOG("1+i", 3.5)', "0.276647377832556+0.626932774314643i"],
      ["=IMLOG(COMPLEX(25, 34), 2.3)", "4.49324546771284+1.12470086031758i"],
      ["=IMLOG(100, 10)", "2"],
      ["=IMTANH(COMPLEX(4,1))", "1.00027905623447+0.00061024092137626i"],
      ["=IMTANH(3.5)", "0.998177897611199"],
      ['=IMTANH("3+2i")', "1.00323862735361-0.00376402564150425i"],
      ["=IMCOTH(COMPLEX(4,1))", "0.999720649533931-0.000609900253822228i"],
      ["=IMCOTH(3.5)", "1.00182542850644"],
      ['=IMCOTH("3+2i")', "0.996757796569358+0.00373971037633696i"],
    ]);
  });

  it("IMLOG in base e, 10 and 2 is IMLN, IMLOG10 and IMLOG2, as Google's notes say", () => {
    ["3+4i", "-2.5+0.1i", "7", "-i"].forEach((z) => {
      assert.equal(formulaValue(`=IMLOG("${z}", EXP(1))`), formulaValue(`=IMLN("${z}")`), z);
      assert.equal(formulaValue(`=IMLOG("${z}", 10)`), formulaValue(`=IMLOG10("${z}")`), z);
      assert.equal(formulaValue(`=IMLOG("${z}", 2)`), formulaValue(`=IMLOG2("${z}")`), z);
    });
  });

  it("keep the suffix written, read a number or a blank as a real number, and refuse what the other IM* functions refuse", () => {
    expectAll([
      ['=IMLOG("1+j", 2)', "0.5+1.1330900354568j"],
      ['=IMTANH("2j")', "-2.18503986326152j"],
      ['=IMCOTH("-2j")', "-0.457657554360286j"],
      ['=IMTANH("")', "0"],
      ['=IMTANH("x")', "#NUM!"],
      ["=IMTANH(TRUE)", "#VALUE!"],
      ['=IMLOG("1+i", TRUE)', "#VALUE!"],
      ["=IMLOG(#N/A, 2)", "#N/A"],
      ["=IMLOG(2, #DIV/0!)", "#DIV/0!"],
    ]);
  });

  it("IMLOG's base is a positive real number other than 1; log 0 and coth 0 are not defined", () => {
    expectAll([
      ["=IMLOG(5, 0)", "#NUM!"],
      ["=IMLOG(5, -2)", "#NUM!"],
      ['=IMLOG(5, "x")', "#VALUE!"],
      ["=IMLOG(5, 1)", "#DIV/0!"],
      ['=IMLOG(5, "4")', String(formulaValue("=IMLOG(5, 4)"))],
      ["=IMLOG(0, 2)", "#NUM!"],
      ["=IMCOTH(0)", "#NUM!"],
      ["=IMTANH(0)", "0"],
    ]);
  });
});

describe("IMLOG, IMTANH and IMCOTH", () => {
  it("reach ±1 far out on the real axis, and refuse an imaginary part past the circular limit, as IMSINH does", () => {
    expectAll([
      ['=IMTANH("1000+i")', "1"],
      ['=IMTANH("-1000-i")', "-1"],
      ['=IMCOTH("-1000+i")', "-1"],
      ['=IMTANH("1+1E10i")', "#NUM!"],
      ['=IMCOTH("1+1E10i")', "#NUM!"],
      ['=IMSINH("1+1E10i")', "#NUM!"],
    ]);
  });

  it("apply to each element of an array", () => {
    assert.deepEqual(formulaValue('=INDEX(IMTANH({0,"2j"}),1,2)'), "-2.18503986326152j");
    assert.deepEqual(formulaValue("=INDEX(IMLOG({8,100},{2,10}),1,2)"), "2");
  });
});

const baseSeed = Number(process.env["COMPLEX_SHEETS_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 300;
// Each part of an answer is written with 15 significant digits.
const TOLERANCE = 1e-13;
// Small enough that e^2z in the reference formula stays finite.
const PART_RANGE = 40;

type Pair = [number, number];

/** A part with 15 significant digits, so complex text carries it exactly. */
const randomPart = (random: Random, range: number): number => Number(((random() * 2 - 1) * range).toPrecision(15));

const textOf = ([re, im]: Pair): string => `${re}${im < 0 ? "" : "+"}${im}i`;

function partsOf(formula: string): Pair {
  const answer = formulaValue(formula);
  const parsed = typeof answer === "string" ? parseComplex(answer, Number) : null;
  assert.ok(parsed, `seed ${baseSeed}: ${formula} answered ${JSON.stringify(answer)}`);
  return [parsed.value.re, parsed.value.im];
}

/** tanh z = (e^2z − 1)/(e^2z + 1), from e^2z = e^2x(cos 2y + i sin 2y). */
function referenceTanh([x, y]: Pair): Pair {
  const size = Math.exp(2 * x);
  const [re, im] = [size * Math.cos(2 * y), size * Math.sin(2 * y)];
  const denominator = (re + 1) ** 2 + im ** 2;
  return [((re - 1) * (re + 1) + im * im) / denominator, (2 * im) / denominator];
}

/** How much tanh magnifies a relative error in z: |2z / sinh 2z|, at least 1; large beside a pole. */
function tanhCondition([x, y]: Pair): number {
  const sinhSize = Math.hypot(Math.sinh(2 * x), Math.sin(2 * y));
  return sinhSize === 0 ? 1 : Math.max(1, Math.hypot(2 * x, 2 * y) / sinhSize);
}

function assertNear(actual: Pair, expected: Pair, label: string, condition = 1): void {
  const scale = Math.max(Math.abs(expected[0]), Math.abs(expected[1]), Number.MIN_VALUE) * condition;
  actual.forEach((part, index) =>
    assert.ok(Math.abs(part - expected[index]!) <= TOLERANCE * scale, `seed ${baseSeed}: ${label}: ${actual.join(", ")} vs ${expected.join(", ")}`),
  );
}

describe(`IMLOG, IMTANH and IMCOTH on generated numbers (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const zs = Array.from({ length: GENERATED }, (): Pair => [randomPart(random, PART_RANGE), randomPart(random, PART_RANGE)]);

  it("IMTANH(z) is (e^2z − 1)/(e^2z + 1)", () => {
    zs.forEach((z) => assertNear(partsOf(`=IMTANH("${textOf(z)}")`), referenceTanh(z), textOf(z), tanhCondition(z)));
  });

  it("IMTANH(z) is IMDIV(IMSINH(z), IMCOSH(z)), and IMCOTH(z) is its reciprocal", () => {
    zs.forEach((z) => {
      const text = textOf(z);
      const tangent = partsOf(`=IMTANH("${text}")`);
      assertNear(tangent, partsOf(`=IMDIV(IMSINH("${text}"),IMCOSH("${text}"))`), text, tanhCondition(z));
      assertNear(partsOf(`=IMDIV(1,IMCOTH("${text}"))`), tangent, text, tanhCondition(z));
    });
  });

  it("IMLOG(z, b) is IMDIV(IMLN(z), LN(b))", () => {
    zs.forEach((z) => {
      const base = Math.abs(randomPart(random, PART_RANGE)) + Number.EPSILON;
      const label = `${textOf(z)} base ${base}`;
      if (base === 1) return;
      assertNear(partsOf(`=IMLOG("${textOf(z)}", ${base})`), partsOf(`=IMDIV(IMLN("${textOf(z)}"), LN(${base}))`), label);
    });
  });
});
