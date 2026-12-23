// TREATMENT.EFFECT and PROPENSITY: refusals, which models each method needs, the layouts it reads, and generated
// properties (row order, a covariate's scale, a shift of y, and IPW at propensities statsmodels would clip, checked
// against the weighted means of PROPENSITY's own answers).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { fittedPropensities, propensityScores, treatmentEffect, type TreatmentEffect } from "../../src/engine/functions/treatment-effect-math.ts";
import { METHODS } from "../../src/engine/functions/treatment-effect-weights-math.ts";
import { spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, seededRandom, type Random } from "./seededRandom.ts";

const SEED = 20261224;
const TRIALS = 6;
const RELATIVE = 1e-9;
const COMBINATIONS = ["ipw/ate", "ipw/att", "ipw/atc", "ra/ate", "ra/att", "ra/atc", "aipw/ate", "ipwra/ate", "ipwra/att", "ipwra/atc"];

/** y, treat and two covariates per row. */
type Sample = [number, number, number, number][];

function normal(random: Random): number {
  const [u, v] = [1 - random(), random()];
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** A sample whose treatment depends on the covariates and whose effect depends on the first one. */
function drawn(random: Random, rows: number, steepness = 1): Sample {
  return Array.from({ length: rows }, (_, i) => {
    const [x1, x2] = [normal(random), normal(random)];
    const t = i < 2 ? i : Number(random() < 1 / (1 + Math.exp(-steepness * (0.5 * x1 - 0.4 * x2))));
    return [1 + 2 * t + x1 - x2 + t * x1 + normal(random), t, x1, x2];
  });
}

const formulaOf = (rows: number, combination = "aipw/ate"): string => {
  const [method, part] = combination.split("/");
  return `=TREATMENT.EFFECT(A1:A${rows},B1:B${rows},C1:D${rows},"${method}","${part}")`;
};

const answerOf = (sample: readonly (readonly StoredCellValue[])[], formula = formulaOf(sample.length)): CellValue[][] => spilledBeside(formula, sample);
/** Within RELATIVE of a number, or equal to a text or error; a missing cell on either side never agrees. */
function close(actual: CellValue | undefined, expected: CellValue | undefined): boolean {
  if (actual === undefined || expected === undefined) return false;
  if (typeof expected !== "number") return actual === expected;
  return typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE * Math.max(1, Math.abs(expected));
}

function assertClose(actual: CellValue[][], expected: CellValue[][], where: string): void {
  assert.equal(actual.length, expected.length, where);
  assert.ok(expected.length > 1, `${where}: ${JSON.stringify(expected)}`);
  expected.forEach((row, r) =>
    row.forEach((cell, c) => assert.ok(close(actual[r]?.[c], cell), `${where} row ${r} column ${c}: ${String(actual[r]?.[c])} vs ${String(cell)}`)),
  );
}

describe("TREATMENT.EFFECT's table", () => {
  it("labels the effect by part and counts the observations", () => {
    const sample = drawn(seededRandom(SEED + 1), 60);
    const answer = answerOf(sample, formulaOf(60, "ipwra/att"));
    assert.deepEqual(answer[0], ["", "coef", "std err", "z", "P>|z|", "[0.025", "0.975]"]);
    assert.deepEqual(
      answer.map((row) => row[0]),
      ["", "ATT", "POM0", "POM1", "No. Observations"],
    );
    assert.deepEqual(answer[4], ["No. Observations", 60, "", "", "", "", ""]);
    assert.ok(close(answer[3]?.[1], Number(answer[1]?.[1]) + Number(answer[2]?.[1])));
  });

  it("defaults to aipw and ate, in any case", () => {
    const sample = drawn(seededRandom(SEED + 2), 50);
    const expected = answerOf(sample, formulaOf(50, "aipw/ate"));
    assertClose(answerOf(sample, "=TREATMENT.EFFECT(A1:A50,B1:B50,C1:D50)"), expected, "defaults");
    assertClose(answerOf(sample, '=TREATMENT.EFFECT(A1:A50,B1:B50,C1:D50,"AIPW","Ate")'), expected, "case");
  });
});

describe("TREATMENT.EFFECT's refusals", () => {
  const sample = drawn(seededRandom(SEED + 3), 40);
  const cases: [string, string, StoredCellValue[][]][] = [
    ["an unknown method", '=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40,"psm")', sample],
    ["an unknown part", '=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40,"ipw","late")', sample],
    ["aipw's att", '=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40,"aipw","att")', sample],
    ["aipw's atc", '=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40,"aipw","atc")', sample],
    ["text in y", "=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40)", sample.map((row, i) => (i === 3 ? ["x", ...row.slice(1)] : row))],
    ["text in treat", "=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D40)", sample.map((row, i) => (i === 3 ? [row[0], "x", ...row.slice(2)] : row))],
  ];
  cases.forEach(([name, formula, rows]) => {
    it(`${name} is #VALUE!`, () => assert.deepEqual(answerOf(rows, formula), [["#VALUE!"]]));
  });

  it("treat of another shape than y is #N/A, covariates of another height #REF!", () => {
    assert.deepEqual(answerOf(sample, "=TREATMENT.EFFECT(A1:A40,B1:B39,C1:D40)"), [["#N/A"]]);
    const treatInARow = [...sample.map((row) => [row[0] ?? 0, "", row[2] ?? 0, row[3] ?? 0]), sample.map((row) => row[1] ?? 0)];
    // The sheet's own long row sits beside the answer, so only the formula's cell is read.
    assert.deepEqual(answerOf(treatInARow, "=TREATMENT.EFFECT(A1:A40,A41:AN41,C1:D40)")[0], ["#N/A"]);
    assert.deepEqual(answerOf(sample, "=TREATMENT.EFFECT(A1:A40,B1:B40,C1:D39)"), [["#REF!"]]);
  });

  it("reads y and the covariates before treat: their #REF! comes before treat's #N/A", () => {
    assert.deepEqual(answerOf(sample, "=TREATMENT.EFFECT(A1:A6,B1:B5,C1:C4)"), [["#REF!"]]);
  });

  it("treat other than 0 and 1, or with one of them only, is #NUM!", () => {
    assert.deepEqual(answerOf(sample.map((row, i) => (i === 5 ? [row[0], 2, row[2], row[3]] : row))), [["#NUM!"]]);
    assert.deepEqual(answerOf(sample.map((row) => [row[0], 1, row[2], row[3]])), [["#NUM!"]]);
  });
});

describe("TREATMENT.EFFECT fits only the models a method uses", () => {
  // Treated exactly where the first covariate is positive: the logit is separated.
  const separated = drawn(seededRandom(SEED + 4), 60).map(([y, , x1, x2]): StoredCellValue[] => [y, Number(x1 > 0), x1, x2]);
  it("a separated propensity is #NUM! for the methods that weight by it, and RA still answers", () => {
    ["ipw/ate", "aipw/ate", "ipwra/ate"].forEach((each) => assert.deepEqual(answerOf(separated, formulaOf(60, each)), [["#NUM!"]], each));
    assert.equal(answerOf(separated, formulaOf(60, "ra/ate")).length, 5);
  });

  // Three treated rows cannot fit a constant and two covariates with any residual left.
  const fewTreated = drawn(seededRandom(SEED + 5), 60).map(([y, , x1, x2], i): StoredCellValue[] => [y, Number(i % 30 === 0 || i === 1), x1, x2]);
  it("an arm with no more rows than the design's columns is #NUM! for the methods that regress in it, and IPW still answers", () => {
    ["ra/ate", "aipw/ate", "ipwra/ate"].forEach((each) => assert.deepEqual(answerOf(fewTreated, formulaOf(60, each)), [["#NUM!"]], each));
    assert.equal(answerOf(fewTreated, formulaOf(60, "ipw/ate")).length, 5);
  });

  it("a covariate constant in one arm makes its regression rank deficient: #NUM!", () => {
    const flat = drawn(seededRandom(SEED + 6), 60).map(([y, t, x1, x2]): StoredCellValue[] => [y, t, x1, t === 1 ? 3 : x2]);
    assert.deepEqual(answerOf(flat, formulaOf(60, "ra/ate")), [["#NUM!"]]);
  });
});

describe("TREATMENT.EFFECT's generated properties", () => {
  it("does not depend on the rows' order", () =>
    forTrials(SEED, TRIALS, (random) => {
      const sample = drawn(random, 50);
      const reversed = sample.toReversed();
      COMBINATIONS.forEach((each) => assertClose(answerOf(reversed, formulaOf(50, each)), answerOf(sample, formulaOf(50, each)), each));
    }));

  it("does not depend on a covariate's scale or origin", () =>
    forTrials(SEED + 1, TRIALS, (random) => {
      const sample = drawn(random, 50);
      const moved = sample.map(([y, t, x1, x2]): StoredCellValue[] => [y, t, x1 * 1000 + 1e8, x2 / 7 + 1e3]);
      COMBINATIONS.forEach((each) => assertClose(answerOf(moved, formulaOf(50, each)), answerOf(sample, formulaOf(50, each)), each));
    }));

  it("carries y's units through, the z and p unchanged, at either end of the doubles", () =>
    forTrials(SEED + 8, TRIALS, (random) => {
      const sample = drawn(random, 50);
      [1e-165, 1e155].forEach((unit) => {
        const rescaled = sample.map(([y, t, x1, x2]): StoredCellValue[] => [y * unit, t, x1, x2]);
        COMBINATIONS.forEach((each) => {
          const [base, answer] = [answerOf(sample, formulaOf(50, each)), answerOf(rescaled, formulaOf(50, each))];
          const inUnits = (cell: CellValue, r: number, c: number): CellValue => (r > 0 && r < 4 && c > 0 && c !== 3 && c !== 4 ? Number(cell) / unit : cell);
          assertClose(
            answer.map((row, r) => row.map((cell, c) => inUnits(cell, r, c))),
            base,
            `${each} ${unit}`,
          );
        });
      });
    }));

  it("codes the arms either way round: the effect changes sign, its error stays", () =>
    forTrials(SEED + 9, TRIALS, (random) => {
      const sample = drawn(random, 50);
      const flipped = sample.map(([y, t, x1, x2]): StoredCellValue[] => [y, 1 - t, x1, x2]);
      ["ipw/ate", "ra/ate", "aipw/ate", "ipwra/ate"].forEach((each) => {
        const [base, answer] = [answerOf(sample, formulaOf(50, each)), answerOf(flipped, formulaOf(50, each))];
        assert.ok(close(answer[1]?.[1], -Number(base[1]?.[1])) && close(answer[1]?.[2], base[1]?.[2]), each);
      });
    }));

  it("moves each POM, and nothing else, with a shift of y", () =>
    forTrials(SEED + 2, TRIALS, (random) => {
      const sample = drawn(random, 50);
      const shifted = sample.map(([y, t, x1, x2]): StoredCellValue[] => [y + 10, t, x1, x2]);
      COMBINATIONS.forEach((each) => {
        const [base, moved] = [answerOf(sample, formulaOf(50, each)), answerOf(shifted, formulaOf(50, each))];
        [1, 2, 3].forEach((r) => assert.ok(close(moved[r]?.[1], Number(base[r]?.[1]) + (r === 1 ? 0 : 10)), `${each} row ${r}`));
        [1, 2, 3].forEach((r) => assert.ok(Math.abs(Number(moved[r]?.[2]) - Number(base[r]?.[2])) <= 1e-7 * Number(base[r]?.[2]), `${each} error ${r}`));
      });
    }));

  it("IPW at propensities statsmodels would clip is the PROPENSITY-weighted difference of means", () =>
    forTrials(SEED + 3, TRIALS, (random) => {
      const sample = drawn(random, 80, 6);
      const ps = spilledColumnBeside("=PROPENSITY(B1:B80,C1:D80)", sample).map(Number);
      const weighted = (arm: number): number => weightedMean(sample, ps, arm);
      const answer = answerOf(sample, formulaOf(80, "ipw/ate"));
      assert.ok(close(answer[2]?.[1], weighted(0)) && close(answer[1]?.[1], weighted(1) - weighted(0)), JSON.stringify(answer));
    }));
});

describe("TREATMENT.EFFECT at the edges of the doubles", () => {
  const sixRows = (controls: readonly number[]): StoredCellValue[][] => [...controls, 1, 3, 2].map((y, i) => [y, Number(i >= 3), (i % 3) - 1]);
  it("keeps POM1 and its error when the controls' outcomes are far larger", () => {
    ["ipw/ate", "ra/ate", "aipw/ate", "ipwra/ate"].forEach((each) => {
      const formula = `=TREATMENT.EFFECT(A1:A6,B1:B6,C1:C6,"${each.split("/")[0] ?? ""}")`;
      const plain = spilledBeside(formula, sixRows([-1, 2, -1]))[3];
      [
        [-1e9, 2e9, -1e9],
        [1e17, 1e17, 1e17],
        [1e180, 1e180, 1e180],
        [1e180, -1e180, 1e180],
      ].forEach((controls) => {
        const answer = spilledBeside(formula, sixRows(controls))[3];
        assert.ok(close(answer?.[1], plain?.[1]) && close(answer?.[2], plain?.[2]), `${each} ${JSON.stringify(answer)}`);
      });
    });
  });

  it("answers when a treated row's fitted propensity rounds to 1, its control probability to 0", () => {
    const rows = [0, 0, 1, 1, 1, 0, 1].map((t, i): StoredCellValue[] => [i + 1, t, [-1, -1, -1, 1, 1, 1, 100][i] ?? 0]);
    const flipped = rows.map(([y, t, x]): StoredCellValue[] => [y ?? 0, 1 - Number(t), x ?? 0]);
    ["ipw", "aipw", "ipwra"].forEach((method) => {
      const formula = `=TREATMENT.EFFECT(A1:A7,B1:B7,C1:C7,"${method}")`;
      const [base, answer] = [spilledBeside(formula, rows)[1], spilledBeside(formula, flipped)[1]];
      assert.ok(close(answer?.[1], -Number(base?.[1])) && close(answer?.[2], base?.[2]), `${method} ${JSON.stringify([base, answer])}`);
    });
  });
});

/** Three controls then three treated, with their outcomes and one covariate. */
const sixRows = (ys: readonly number[], xs: readonly number[]): StoredCellValue[][] => ys.map((y, i) => [y, Number(i >= 3), xs[i] ?? 0]);
const ATE_METHODS = ["ipw", "ra", "aipw", "ipwra"];
const sixRowFormula = (method: string): string => `=TREATMENT.EFFECT(A1:A6,B1:B6,C1:C6,"${method}")`;

describe("TREATMENT.EFFECT's offsets and units", () => {
  const [methods, formulaFor] = [ATE_METHODS, sixRowFormula];

  it("gives a constant outcome no effect, no error, and no z or p", () => {
    const sevenRows = [0, 0, 1, 1, 1, 0, 1].map((t, i): StoredCellValue[] => [10, t, i + 1]);
    // 0.1 is not a double, and every third row treated leaves sums of it that round differently in the two arms.
    const fortyTwoRows = Array.from({ length: 42 }, (_, i): StoredCellValue[] => [0.1, Number(i % 3 === 0), i + 1]);
    [sevenRows, fortyTwoRows].forEach((rows) =>
      methods.forEach((method) => {
        const answer = spilledBeside(`=TREATMENT.EFFECT(A1:A${rows.length},B1:B${rows.length},C1:C${rows.length},"${method}")`, rows);
        assert.deepEqual(answer[1]?.slice(0, 5), ["ATE", 0, 0, "#NUM!", "#NUM!"], `${method} ${rows.length}`);
        assert.deepEqual(answer[3]?.slice(1, 3), [rows[0]?.[0], 0], `${method} ${rows.length}`);
      }),
    );
  });

  it("fits each arm in its own basis: a covariate nearly constant within each arm keeps RA's error", () => {
    const spread = 2 ** -25;
    const xs = [-1 - spread, -1, -1 + spread, 1 - spread, 1, 1 + spread];
    const expected = Math.sqrt(2 / 3 + 1 / (2 * spread * spread));
    [xs, xs.map((x) => 3 * x)].forEach((covariate) => {
      const answer = spilledBeside(formulaFor("ra"), sixRows([1, -2, 1, 43e6, 43e6, 43e6], covariate));
      assert.ok(close(answer[1]?.[2], expected), JSON.stringify(answer[1]));
    });
  });

  it("builds each arm's basis from the covariate as given, not after the pooled centre has merged close values", () => {
    const spread = 2 ** -53;
    const xs = [-spread, 0, spread, 1, 2, 3];
    const expected = Math.sqrt(2 / 3 + 1 / (2 * spread * spread));
    [xs, xs.map((x) => 3 * x)].forEach((covariate) => {
      const answer = spilledBeside(formulaFor("ra"), sixRows([1, -2, 1, 2e16, 2e16, 2e16], covariate));
      assert.ok(close(answer[2]?.[1], 0) && close(answer[1]?.[2], expected), JSON.stringify(answer));
    });
  });
});

describe("TREATMENT.EFFECT at the ends of the doubles", () => {
  const [methods, formulaFor] = [ATE_METHODS, sixRowFormula];
  it("keeps each arm's digits when the arms' outcomes are hundreds of orders apart", () => {
    const small = 1e-150;
    methods.forEach((method) => {
      const plain = spilledBeside(formulaFor(method), sixRows([0, 0, 0, 1, 3, 2], [1, 2, 3, 1, 2, 3]))[3];
      const apart = spilledBeside(formulaFor(method), sixRows([1e200, 1e200, 1e200, small, 3 * small, 2 * small], [1, 2, 3, 1, 2, 3]))[3];
      assert.ok(close(Number(apart?.[1]) / small, plain?.[1]) && close(Number(apart?.[2]) / small, plain?.[2]), `${method} ${JSON.stringify(apart)}`);
      assert.ok(close(apart?.[3], plain?.[3]) && close(apart?.[4], plain?.[4]), method);
      const effect = spilledBeside(formulaFor(method), sixRows([1e200, 1e200, 1e200, small, 3 * small, 2 * small], [1, 2, 3, 1, 2, 3]))[1];
      assert.ok(close(Number(effect?.[2]) / small, plain?.[2]), `${method} effect ${JSON.stringify(effect)}`);
    });
  });

  it("keeps z and p when the controls are all 0 and the treated subnormal", () => {
    methods.forEach((method) => {
      const [plain, tiny] = [1, 1e-310].map((unit) => spilledBeside(formulaFor(method), sixRows([0, 0, 0, unit, 3 * unit, 2 * unit], [1, 2, 3, 1, 2, 3]))[1]);
      assert.ok(close(tiny?.[3], plain?.[3]) && close(tiny?.[4], plain?.[4]), `${method} ${JSON.stringify(tiny)}`);
    });
  });

  it("rounds an interval about a 0 estimate once, from the error's own units", () => {
    const b = Number.MIN_VALUE;
    const answer = spilledBeside(formulaFor("ipw"), sixRows([0, b, -b, 0, b, -b], [1, 2, 3, 1, 2, 3]));
    [1, 2, 3].forEach((r) => assert.deepEqual(answer[r]?.slice(5), [-b, b], JSON.stringify(answer[r])));
  });

  it("forms z, p and the interval before rounding into y's units", () => {
    const ys = [1, 2, 1, 1, 3, 2];
    const plain = spilledBeside(formulaFor("ipw"), sixRows(ys, [1, 2, 3, 1, 2, 3]))[1];
    const tiny = spilledBeside(
      formulaFor("ipw"),
      sixRows(
        ys.map((y) => y * Number.MIN_VALUE),
        [1, 2, 3, 1, 2, 3],
      ),
    )[1];
    assert.ok(close(tiny?.[3], plain?.[3]) && close(tiny?.[4], plain?.[4]), JSON.stringify(tiny));
    const huge = spilledBeside(formulaFor("ipw"), sixRows([1.7e308, -1.7e308, 1.7e308, 0, 0, 0], [1, 2, 3, 1, 2, 3]))[1];
    assert.equal(huge?.[5], "#NUM!");
    assert.ok(typeof huge?.[6] === "number" && huge[6] > 1e308, JSON.stringify(huge));
  });

  it("keeps the effect and its error under an offset larger than the outcomes' spread", () => {
    const ys = [1, 2, 1, 1, 3, 2];
    methods.forEach((method) => {
      const [base, offset] = [ys, ys.map((y) => 1e15 + y)].map((each) => spilledBeside(formulaFor(method), sixRows(each, [1, 2, 3, 1, 2, 3]))[1]);
      assert.ok(close(offset?.[1], base?.[1]) && close(offset?.[2], base?.[2]), `${method} ${JSON.stringify([base, offset])}`);
    });
  });

  it("answers for covariates near the largest double as for the same covariates near 1", () => {
    const ys = [1, 2, 1, 1, 3, 2];
    const near = [4, 8, 12, 4, 8, 12];
    methods.forEach((method) => {
      const [base, large] = [near, near.map((x) => x * 1e307)].map((xs) => spilledBeside(formulaFor(method), sixRows(ys, xs)));
      assertClose(large, base, method);
    });
  });

  it("is #NUM! when an answer in y's units would pass the largest double", () => {
    assert.deepEqual(spilledBeside(formulaFor("ra"), sixRows([1e308, -1e308, 1e308, 0, 0, 0], [1, 2, 3, 10, 11, 12])), [["#NUM!"]]);
  });
});

const scoresAt = (labels: readonly number[], unit: number): CellValue[][] =>
  spilledBeside(
    "=PROPENSITY(A1:A6,B1:B6)",
    labels.map((t, i) => [t, i < 3 ? -unit : unit]),
  );

describe("PROPENSITY", () => {
  it("does not depend on a covariate's units: each stratum's share, or #NUM! when separated", () => {
    [1, 1e12].forEach((unit) => {
      const shares = scoresAt([0, 0, 1, 1, 1, 0], unit).map((row) => row[0]);
      assert.ok(
        [1, 1, 1, 2, 2, 2].every((thirds, i) => close(shares[i], thirds / 3)),
        `${unit} ${JSON.stringify(shares)}`,
      );
      assert.deepEqual(scoresAt([0, 0, 0, 1, 1, 1], unit), [["#NUM!"]], String(unit));
    });
  });

  it("lays a treat grid of several rows and columns out as it is", () => {
    const answer = spilledBeside("=PROPENSITY(A1:C2,A3:C4)", [
      [0, 0, 1],
      [1, 0, 1],
      [-1, -1, 1],
      [1, 1, -1],
    ]);
    const expected = [
      [1, 1, 2],
      [2, 2, 1],
    ];
    assert.equal(answer.length, 2, JSON.stringify(answer));
    expected.forEach((row, r) => row.forEach((thirds, c) => assert.ok(close(answer[r]?.[c], thirds / 3), JSON.stringify(answer))));
  });

  it("lays its answers out as treat", () => {
    const answer = spilledBeside("=PROPENSITY(A1:F1,A2:F2)", [
      [0, 0, 1, 1, 1, 0],
      [-1, -1, -1, 1, 1, 1],
    ]);
    assert.equal(answer.length, 1);
    assert.ok(
      [1, 1, 1, 2, 2, 2].every((thirds, i) => close(answer[0]?.[i], thirds / 3)),
      JSON.stringify(answer),
    );
  });
});

describe("TREATMENT.EFFECT and PROPENSITY at a large origin", () => {
  const rows = 12000;
  const ts = Array.from({ length: rows }, (_, i) => i % 2);
  const ys = ts.map((t, i) => (i % 7) + t);
  const xs = ts.map((_, i) => Number(i < 4));
  const shifted = xs.map((x) => x + 8000000000004000);

  it("keeps the scores and estimates when an exact shift leaves the covariate's values close together", () => {
    assert.ok(Array.isArray(propensityScores(ts, [xs])));
    METHODS.forEach((method) => assert.ok(!isSpreadsheetErrorValue(treatmentEffect({ ys, ts, columns: [xs] }, method, "ate")), method));
    assert.deepEqual(propensityScores(ts, [shifted]), propensityScores(ts, [xs]));
    METHODS.forEach((method) =>
      assert.deepEqual(treatmentEffect({ ys, ts, columns: [shifted] }, method, "ate"), treatmentEffect({ ys, ts, columns: [xs] }, method, "ate"), method),
    );
  });
});

describe("TREATMENT.EFFECT at a power of two and beside cancelling outcomes", () => {
  it("answers the same at four times the units of a covariate whose largest value is just below a power of two", () => {
    const [a, b] = [2 ** -1022, 2 ** -970];
    const xs = [0, -a, a + Number.MIN_VALUE, 0, 1, 2 - 2 ** -52];
    const ys = [-2 * b, b, b, 1, 2, 1];
    const [plain, scaled] = [1, 4].map((unit) =>
      spilledBeside(
        sixRowFormula("ra"),
        sixRows(
          ys,
          xs.map((x) => unit * x),
        ),
      ),
    );
    assert.equal(typeof plain[1]?.[1], "number", JSON.stringify(plain));
    assert.deepEqual(scaled, plain);
  });

  it("answers in four times the units for outcomes four times as large", () => {
    const h = 2 ** 60;
    const ys = [h, -h, 0, 1, 1, 1];
    const xs = [1, 2, 3, 1, 2, 3];
    const answerAt = (unit: number): CellValue[][] =>
      spilledBeside(
        sixRowFormula("ipwra"),
        sixRows(
          ys.map((y) => unit * y),
          xs,
        ),
      );
    const [plain, scaled] = [answerAt(1), answerAt(4)];
    assert.equal(typeof plain[1]?.[1], "number", JSON.stringify(plain));
    [1, 2, 3].forEach((row) => [1, 2, 5, 6].forEach((column) => assert.equal(scaled[row]?.[column], 4 * Number(plain[row]?.[column]), `${row} ${column}`)));
    [1, 2, 3].forEach((row) => assert.deepEqual(scaled[row]?.slice(3, 5), plain[row]?.slice(3, 5), String(row)));
  });

  it("keeps a treated outcome of 1 beside control outcomes of ±2⁶⁰ that cancel", () => {
    const h = 2 ** 60;
    ATE_METHODS.forEach((method) => {
      const answer = spilledBeside(sixRowFormula(method), sixRows([h, -h, 0, 1, 1, 1], [1, 2, 3, 1, 2, 3]));
      assert.deepEqual(
        [1, 2, 3].map((row) => answer[row]?.[1]),
        [1, 0, 1],
        method,
      );
    });
  });
});

describe("TREATMENT.EFFECT where an arm's predictions are not needed", () => {
  const near = 2 ** -520;
  const cases = [
    { part: "atc", ts: [0, 0, 0, 1, 1, 1], effect: 2 },
    { part: "att", ts: [1, 1, 1, 0, 0, 0], effect: -2 },
  ];

  it("answers the ATE while the arms' predictions at each other's rows are doubles, and #NUM! beyond", () => {
    const answerAt = (far: number, method: string): CellValue[][] => {
      const xs = [-near, 0, near, -far, 0, far];
      return spilledBeside(sixRowFormula(method), sixRows([1, -2, 1, 3, 0, 3], xs));
    };
    ["ra", "ipwra", "aipw"].forEach((method) => {
      const inRange = answerAt(2 ** 500, method)[1];
      assert.ok(close(inRange?.[1], 2) && close(inRange?.[2], Math.sqrt(4 / 3)), `${method} ${JSON.stringify(inRange)}`);
      assert.deepEqual(answerAt(2 ** 510, method), [["#NUM!"]], method);
    });
  });

  it("answers the ATC and the ATT when the other arm's covariate is too far for this arm's basis", () => {
    [2 ** 510, 2 ** 600].forEach((far) => {
      const xs = [-near, 0, near, -far, 0, far];
      ["ra", "ipwra"].forEach((method) =>
        cases.forEach(({ part, ts, effect }) => {
          const rows = [1, -2, 1, 3, 0, 3].map((y, i) => [y, ts[i] ?? 0, xs[i] ?? 0]);
          const answer = spilledBeside(`=TREATMENT.EFFECT(A1:A6,B1:B6,C1:C6,"${method}","${part}")`, rows)[1];
          assert.ok(close(answer?.[1], effect) && close(answer?.[2], Math.sqrt(4 / 3)), `${method} ${part} ${JSON.stringify(answer)}`);
        }),
      );
    });
  });
});

describe("TREATMENT.EFFECT averaging far predictions", () => {
  const valueOf = ({ mantissa, exponent }: { mantissa: number; exponent: number }): number => mantissa * 2 ** exponent;
  const valuesOf = (answer: TreatmentEffect | SpreadsheetError): number[][] => {
    assert.ok(!isSpreadsheetErrorValue(answer));
    return [answer.estimates.map(valueOf), answer.errors.map(valueOf)];
  };
  const far = 2 ** 60;
  const REGRESSION_METHODS = ["ra", "ipwra", "aipw"] as const;

  it("keeps the control fit's constant when its predictions at far rows cancel", () => {
    REGRESSION_METHODS.forEach((method) => {
      const [estimates] = valuesOf(treatmentEffect({ ys: [0, 3, 3, 4, 4, 4], ts: [0, 0, 0, 1, 1, 1], columns: [[-1, 0, 1, -far, 0, far]] }, method, "ate"));
      assert.deepEqual(estimates, [2, 2, 4], method);
    });
  });

  it("keeps IPW's small outcomes that come after many large ones, in either order", () => {
    const half = 2 ** 15;
    const small = 2 ** -40;
    const control = Array.from({ length: half }, (_, i) => ({ x: i % 2, y: i === 0 ? 0 : i < half / 2 ? 1 : small }));
    const exact = (half / 2 - 1 + (half / 2) * small) / half;
    [control, [control[0], control[1], ...control.slice(2).reverse()]].forEach((treated) => {
      const rows = [...control.map((row) => ({ ...row, t: 0 })), ...treated.map((row) => ({ x: row?.x ?? 0, y: row?.y ?? 0, t: 1 }))];
      const data = { ys: rows.map((row) => row.y), ts: rows.map((row) => row.t), columns: [rows.map((row) => row.x)] };
      const [estimates] = valuesOf(treatmentEffect(data, "ipw", "ate"));
      assert.deepEqual(estimates, [0, exact, exact]);
    });
  });

  it("keeps a far population's small mean in the error", () => {
    const [, errors] = valuesOf(treatmentEffect({ ys: [1, -2, 1, 2, 2, 2], ts: [0, 0, 0, 1, 1, 1], columns: [[-1, 0, 1, -far, 1, far]] }, "ra", "ate"));
    assert.ok(close(errors[0], Math.sqrt(2 / 3 + 1 / 72)), JSON.stringify(errors));
  });

  it("answers in either order when the basis at far rows sums past the doubles", () => {
    const [near, distant] = [2 ** -520, 2 ** 503];
    const ys = [1, -1, -1, 1, 2, 2, 2, 2];
    const ts = [0, 0, 0, 0, 1, 1, 1, 1];
    [
      [-distant, -distant, distant, distant],
      [-distant, distant, -distant, distant],
    ].forEach((treatedXs) =>
      REGRESSION_METHODS.forEach((method) => {
        const [estimates, errors] = valuesOf(treatmentEffect({ ys, ts, columns: [[-near, 0, 0, near, ...treatedXs]] }, method, "ate"));
        assert.ok(close(estimates[0], 2) && close(errors[0], 1 / 2), `${method} ${JSON.stringify([estimates, errors])}`);
      }),
    );
  });
});

describe("TREATMENT.EFFECT where IPWRA's weights all but vanish on part of an arm", () => {
  const ys = [0.5, 0.5, 0.5, 0.5, 0, 1, 2, 2, 4];
  const ts = [0, 0, 0, 0, 1, 1, 1, 1, 1];
  const QUARTERS = 4;
  const [LEVEL_VARIANCE, SMALL_LEVEL_VARIANCE, CONTROL_X_SPREAD] = [2 / 9, 1 / 2, 2.75 / 16];
  const analyticError = (far: number): number => {
    const reach = 1 / (QUARTERS * far);
    return Math.sqrt((1 + reach) ** 2 * LEVEL_VARIANCE + reach ** 2 * SMALL_LEVEL_VARIANCE + (2 / far) ** 2 * CONTROL_X_SPREAD);
  };

  it("gives the analytic error for the ATC and, with the labels swapped, the ATT", () => {
    [56, 60, 120].forEach((far) => {
      const columns = [[-1, -1, 0, 1, 0, 0, 0, far, far]];
      const atc = treatmentEffect({ ys, ts, columns }, "ipwra", "atc");
      const att = treatmentEffect({ ys, ts: ts.map((t) => 1 - t), columns }, "ipwra", "att");
      [atc, att].forEach((answer) => {
        assert.ok(!isSpreadsheetErrorValue(answer), String(far));
        const error = answer.errors[0];
        assert.ok(error !== undefined && close(error.mantissa * 2 ** error.exponent, analyticError(far)), `${far} ${JSON.stringify(error)}`);
      });
    });
  });
});

describe("TREATMENT.EFFECT where IPWRA's first outcome is on an all but weightless row", () => {
  const tiny = 2 ** -55;
  const controls = [-1, -1, -1, -1, 0, 1].flatMap((z) => [-0.25, 0.75].map((x) => [0.5, 0, x, z]));
  const far = [-1, 1].map((x) => [x, 1, x, 200]);
  const near = [-1, 0, 1, 1].flatMap((z) => [-tiny, tiny].map((x) => [x, 1, x, z]));
  const CONTROL_ROWS = 12;
  const analyticError = 0.5 / Math.sqrt(CONTROL_ROWS);

  it("keeps the heavy rows' slope in either order, for the ATC and, with the labels swapped, the ATT", () => {
    [
      [...controls, ...far, ...near],
      [...controls, ...near, ...far],
    ].forEach((rows) => {
      const [ys, ts, xs, zs] = [0, 1, 2, 3].map((c) => rows.map((row) => row[c] ?? 0));
      const data = { ys: ys ?? [], ts: ts ?? [], columns: [xs ?? [], zs ?? []] };
      const answers = [
        { answer: treatmentEffect(data, "ipwra", "atc"), sign: -1 },
        { answer: treatmentEffect({ ...data, ts: data.ts.map((t) => 1 - t) }, "ipwra", "att"), sign: 1 },
      ];
      answers.forEach(({ answer, sign }) => {
        assert.ok(!isSpreadsheetErrorValue(answer));
        const [effect, error] = [answer.estimates[0], answer.errors[0]];
        assert.ok(effect !== undefined && close(effect.mantissa * 2 ** effect.exponent, sign / 4), JSON.stringify(effect));
        assert.ok(error !== undefined && close(error.mantissa * 2 ** error.exponent, analyticError), JSON.stringify(error));
      });
    });
  });
});

describe("TREATMENT.EFFECT on a near-collinear design", () => {
  const ys = [1, -1, -1, 1, 1.4, 1.4, 1.4, 1.4];
  const ts = [0, 0, 0, 0, 1, 1, 1, 1];
  const xs = [1, 1, -1, -1, 1, 1, -1, -1];
  const hs = [1, -1, 1, -1, 3, 1, 3, 1];
  const nearX = (unit: number): number[] => xs.map((x, i) => unit * (x + 2 ** -25 * (hs[i] ?? 0)));
  const raAt = (unit: number): TreatmentEffect | SpreadsheetError => treatmentEffect({ ys, ts, columns: [xs, nearX(unit)] }, "ra", "ate");

  it("gives RA's analytic error, and the same digits for a power-of-two change of units", () => {
    const plain = raAt(1);
    assert.ok(!isSpreadsheetErrorValue(plain));
    const error = plain.errors[0];
    assert.ok(error !== undefined && close(error.mantissa * 2 ** error.exponent, Math.SQRT1_2), JSON.stringify(error));
    assert.deepEqual(raAt(4), plain);
  });
});

describe("PROPENSITY's refusals", () => {
  it("refuses a treat that is not 0 and 1", () => {
    assert.deepEqual(scoresAt([0, 0, 1, 1, 1, 0.5], 1), [["#NUM!"]]);
  });

  it("refuses a design at least as wide as it is tall before the logit is fitted", () => {
    const neverFitted = (): never => assert.fail("the logit was fitted");
    const ts = [0, 1, 0];
    [3, 4].forEach((width) => {
      const design = Array.from({ length: width }, (_, j) => ts.map((_, i) => (i + 1) ** j));
      assert.equal(fittedPropensities(ts, design, neverFitted), NUM_ERROR);
    });
  });

  it("refuses a design at least as wide as it is tall, as TREATMENT.EFFECT does", () => {
    const wide: StoredCellValue[][] = [
      [0, 1],
      [1, 2],
      [3, 5],
      [8, 13],
    ];
    assert.deepEqual(spilledBeside("=PROPENSITY(A1:B1,A2:B4)", wide), [["#NUM!"]]);
    assert.deepEqual(spilledBeside('=TREATMENT.EFFECT(A2:B2,A1:B1,A3:B4,"ipw")', wide), [["#NUM!"]]);
  });
});

describe("TREATMENT.EFFECT's p", () => {
  it("rounds a two-sided p near the smallest double once", () => {
    const answer = spilledBeside(sixRowFormula("ipw"), sixRows([1, -2, 1, 45.44, 42.44, 45.44], [0, 1, 2, 0, 1, 2]))[1];
    assert.equal(answer?.[4], Number.MIN_VALUE, JSON.stringify(answer));
  });
});

describe("TREATMENT.EFFECT's layouts", () => {
  it("reads y, treat and the covariates in rows as in columns", () => {
    const sample = drawn(seededRandom(SEED + 7), 40);
    const columns = sample[0]?.map((_, c) => sample.map((row) => row[c] ?? 0)) ?? [];
    const answer = answerOf(columns, '=TREATMENT.EFFECT(A1:AN1,A2:AN2,A3:AN4,"ipwra","atc")');
    assertClose(answer, answerOf(sample, formulaOf(40, "ipwra/atc")), "rows");
  });
});

/** The IPW mean of one arm's y: weighted by 1/p (treated) or 1/(1 − p) (controls). */
function weightedMean(sample: Sample, ps: readonly number[], arm: number): number {
  const rows = sample.map((row, i) => ({ y: row[0], t: row[1], p: ps[i] ?? 0 })).filter((row) => row.t === arm);
  const weights = rows.map((row) => (arm === 1 ? 1 / row.p : 1 / (1 - row.p)));
  return rows.reduce((sum, row, i) => sum + (weights[i] ?? 0) * row.y, 0) / weights.reduce((sum, weight) => sum + weight, 0);
}
