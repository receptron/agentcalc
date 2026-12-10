// MAD, SEM, IQR, ENTROPY and VARIATION, which Excel and Google Sheets do not have. Checked against
// scipy.stats (the fixture written by tests/tools/generate_robust_statistics_reference.py, over data
// with blanks and text), against Excel's own functions over generated data, and the argument rules.
// Generated cases print their seed; rerun one with ROBUST_STATISTICS_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coefficientOfVariation,
  entropy,
  interquartileRange,
  medianAbsoluteDeviation,
  NORMAL_MAD_SCALE,
  standardError,
} from "../../src/engine/functions/robust-statistics-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOf } from "./formulaColumns.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isClose } from "./scipyReference.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const FIXTURE = "robust-statistics-reference.json";
const ROUNDS = 150;
const NAMES = ["MAD", "SEM", "IQR", "ENTROPY", "VARIATION"];

type Column = (number | string)[];

interface MixedCase {
  formula: string;
  columns: Column[];
  value: string;
}

const isColumn = (value: unknown): value is Column => Array.isArray(value) && value.every((cell) => typeof cell === "number" || typeof cell === "string");
const isMixedCase = (value: unknown): value is MixedCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  typeof Reflect.get(value, "value") === "string" &&
  Array.isArray(Reflect.get(value, "columns")) &&
  [Reflect.get(value, "columns")].flat().every(isColumn);

const answer = (formula: string, columns: Column[] = []): CellValue | undefined => valuesOf([formula], columns)[0];

const answers = (actual: CellValue | undefined, expected: string): boolean =>
  expected.startsWith("#") ? actual === expected : isClose(actual, Number(expected));

describe("against scipy.stats", () => {
  it("answers every case of the fixture within 1e-9, blanks and text skipped", () => {
    const cases = referenceCases(FIXTURE, isMixedCase);
    cases.forEach(({ formula, columns, value }) => {
      const actual = answer(formula, columns);
      assert.ok(answers(actual, value), `${formula} ${JSON.stringify(columns)}: ${String(actual)} vs ${value}`);
    });
    [...NAMES, '"normal"', ",,2.0)", "B1:B"].forEach((part) =>
      assert.ok(
        cases.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
    ["#NUM!", "#DIV/0!"].forEach((error) =>
      assert.ok(
        cases.some(({ value }) => value === error),
        error,
      ),
    );
    assert.ok(cases.some(({ columns }) => columns.flat().includes("n/a")));
  });
});

describe("the issue's examples", () => {
  it("answers scipy's values", () => {
    const expectations: [string, number][] = [
      ["=MAD({1,2,3,4,100})", 1],
      ['=MAD({1,2,3,4,100}, "normal")', 1.482602218505602],
      ["=SEM({2,4,4,4,5,5,7,9})", 0.7559289460184544],
      ["=IQR({1,2,3,4,5,6,7,8})", 3.5],
      ["=ENTROPY({0.5,0.25,0.25}, , 2)", 1.5],
      ["=VARIATION({2,4,4,4,5,5,7,9})", 0.4],
      ["=ENTROPY({1,2,3}, {3,2,1})", 0.3662040962227033],
    ];
    assert.deepEqual(
      expectations.filter(([formula, expected]) => !isClose(answer(formula), expected)),
      [],
    );
  });
});

describe("reading the arguments", () => {
  const column = [4, "", "text", 1, "=TRUE()", 9, 2];

  it("skips blanks, text and flags in a range as AVERAGE does", () => {
    ["SEM", "IQR", "VARIATION", "MAD"].forEach((name) => assert.equal(answer(`=${name}(A1:A7)`, [column]), answer(`=${name}({4,1,9,2})`), name));
    assert.equal(answer("=ENTROPY(A1:A7)", [column]), answer("=ENTROPY({4,1,9,2})"));
  });

  it("takes several arguments in SEM, IQR and VARIATION, as AVERAGE does", () => {
    ["SEM", "IQR", "VARIATION"].forEach((name) => assert.equal(answer(`=${name}({4,1},9,{2})`), answer(`=${name}({4,1,9,2})`), name));
  });

  it("reads a union's areas in SEM, IQR and VARIATION as separate arguments", () => {
    ["SEM", "IQR", "VARIATION"].forEach((name) =>
      assert.equal(answer(`=${name}((A1:A2,A4))`, [[1, 2, 9, 4]]), answer(`=${name}(A1:A2,A4)`, [[1, 2, 9, 4]]), name),
    );
  });

  it("reads MAD's scale as a number or the word normal in any case; another word is #VALUE!", () => {
    assert.equal(answer('=MAD({1,2,3,4,100}, "NORMAL")'), answer('=MAD({1,2,3,4,100}, "normal")'));
    assert.equal(answer("=MAD({1,2,3,4,100}, 0.5)"), 2);
    assert.equal(answer('=MAD({1,2,3,4,100}, "huber")'), "#VALUE!");
    assert.equal(answer("=MAD({1,2,3,4,100}, 0)"), "#NUM!");
    assert.equal(answer("=MAD({1,2,3,4,100}, 1/0)"), "#DIV/0!");
  });

  it("pairs ENTROPY's p and q by position, and q of another size is #N/A", () => {
    assert.equal(
      answer("=ENTROPY(A1:A3, B1:B3)", [
        [1, "", 3],
        [3, 2, 1],
      ]),
      answer("=ENTROPY({1,3}, {3,1})"),
    );
    assert.equal(answer("=ENTROPY({1,2,3}, {1,2})"), "#N/A");
  });

  it("answers an error in the data", () => {
    NAMES.forEach((name) => assert.equal(answer(`=${name}(A1:A3)`, [[1, "=NA()", 3]]), "#N/A", name));
  });

  it("answers the Excel neighbour's error where scipy answers NaN", () => {
    const expectations: [string, string][] = [
      ["=MAD(A1:A2)", "#NUM!"],
      ["=IQR(A1:A2)", "#NUM!"],
      ["=SEM({5})", "#DIV/0!"],
      ["=VARIATION(A1:A2)", "#DIV/0!"],
      ["=VARIATION({-1,1})", "#DIV/0!"],
      ["=ENTROPY({0,0})", "#DIV/0!"],
      ["=ENTROPY({1,-1,2})", "#NUM!"],
      ["=ENTROPY({1,1}, {1,0})", "#NUM!"],
      ["=ENTROPY({1,1}, , 1)", "#NUM!"],
      ["=ENTROPY({1,1}, , 0)", "#NUM!"],
    ];
    expectations.forEach(([formula, expected]) => assert.equal(answer(formula, [["", "x"]]), expected, formula));
  });
});

describe("the rules on their own", () => {
  it("answers #NUM! for weights and bases that are not finite", () => {
    assert.equal(entropy([1, Number.NaN], undefined, Math.E), NUM_ERROR);
    assert.equal(entropy([1, Number.POSITIVE_INFINITY], undefined, Math.E), NUM_ERROR);
    assert.equal(entropy([1, 1], undefined, Number.POSITIVE_INFINITY), NUM_ERROR);
    assert.equal(entropy([1, 1], [Number.NaN, 1], 2), NUM_ERROR);
    assert.equal(entropy([], undefined, 2), DIV_ZERO_ERROR);
  });

  it("normalises weights whose total overflows, and the entropy of one weight is 0, not −0", () => {
    assert.ok(isClose(entropy([1e308, 1e308], undefined, Math.E), Math.LN2));
    assert.ok(isClose(entropy([5e307, 1.5e308], [1e308, 1e308], Math.E), Number(entropy([1, 3], [1, 1], Math.E))));
    assert.ok(Object.is(entropy([5], undefined, 2), 0));
  });

  it("keeps the answer where the arithmetic overflows, and refuses one too large for a number", () => {
    // scipy's sem answers infinity here; the values are 2e172 and 3e172, so the true SEM is 5e171.
    assert.ok(isClose(standardError([2e172, 3e172]), 5e171));
    assert.ok(isClose(coefficientOfVariation([2e172, 3e172]), 0.2));
    assert.ok(isClose(interquartileRange([1e308, 1.2e308, 1.5e308, 1.7e308]), 4e307));
    assert.ok(isClose(medianAbsoluteDeviation([-1.5e308, 1.5e308, 1.6e308, -1.6e308], 1), 1.55e308));
    assert.equal(interquartileRange([-1.5e308, 1.5e308, 1.6e308, -1.6e308]), NUM_ERROR);
    assert.equal(medianAbsoluteDeviation([-1.7e308, 1.7e308, 1.7e308, -1.7e308], 0.5), NUM_ERROR);
  });

  it("scales MAD by the normal quartile, and refuses a scale that is not positive", () => {
    assert.ok(isClose(NORMAL_MAD_SCALE, 0.6744897501960817));
    assert.equal(medianAbsoluteDeviation([1, 2], Number.NaN), NUM_ERROR);
    assert.equal(medianAbsoluteDeviation([1, 2], -1), NUM_ERROR);
    assert.equal(medianAbsoluteDeviation([], 1), NUM_ERROR);
  });
});

const baseSeed = Number(process.env["ROBUST_STATISTICS_SEED"] ?? Date.now() % 1_000_000);

const drawData = (random: Random): number[] =>
  Array.from({ length: 2 + Math.floor(random() * 30) }, () => pick(random, [Math.round(random() * 10), random() * 100 - 50, 1 + random()]));

const literal = (values: readonly number[]): string => `{${values.join(",")}}`;

describe(`generated data (seed ${baseSeed}; rerun with ROBUST_STATISTICS_SEED=${baseSeed})`, () => {
  it("agrees with Excel's own functions: STDEV.S/√n, QUARTILE.INC, STDEV.P/AVERAGE, MEDIAN of the distances", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }, () => {
      const data = literal(drawData(random));
      const label = `seed ${baseSeed}: ${data}`;
      const pairs: [string, string][] = [
        [`=SEM(${data})`, `=STDEV.S(${data})/SQRT(COUNT(${data}))`],
        [`=IQR(${data})`, `=QUARTILE.INC(${data},3)-QUARTILE.INC(${data},1)`],
        [`=VARIATION(${data})`, `=STDEV.P(${data})/AVERAGE(${data})`],
        [`=MAD(${data})`, `=MEDIAN(ABS(${data}-MEDIAN(${data})))`],
      ];
      pairs.forEach(([formula, excel]) => {
        const expected = answer(excel);
        assert.ok(typeof expected === "number" ? isClose(answer(formula), expected, 1e-12, 1e-12) : answer(formula) === expected, `${label} ${formula}`);
      });
    });
  });

  it("ENTROPY lies between 0 and ln n, divergence is 0 from itself and never below 0, and a base only rescales", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: ROUNDS }, () => {
      const p = [1, ...drawData(random).map(Math.abs)];
      const q = p.map(() => 0.1 + random());
      const label = `seed ${baseSeed}: ${literal(p)} ${literal(q)}`;
      const nats = Number(entropy(p, undefined, Math.E));
      assert.ok(nats >= -1e-12 && nats <= Math.log(p.length) + 1e-12, label);
      assert.ok(isClose(entropy(p, undefined, 2), nats / Math.LN2, 1e-12, 1e-15), label);
      assert.ok(Math.abs(Number(entropy(q, q, Math.E))) < 1e-12, label);
      assert.ok(Number(entropy(p, q, Math.E)) >= -1e-12, label);
    });
  });
});
