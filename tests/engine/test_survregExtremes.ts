// SURVREG at the ends of the doubles: covariates near the largest number, and covariates or effects whose sizes or
// differences are near the smallest, where rounding in a standardised value would change the answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { ALONE, nearRelative, SAME_MAXIMUM } from "./survregAnswers.ts";
import { near, numberAt } from "./tableNumbers.ts";
import { DISTRIBUTIONS } from "../../src/engine/functions/survreg-laws.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

describe("covariates near the largest number", () => {
  it("scales covariates of mixed sign whose deviations overflow, and slope errors near the largest number", () => {
    const medians = spilledColumnBeside(`=SURVREG({2;1;2;4}, {1;1;1;1}, {-1.5e308;1.5e308;1.5e308;1.5e308}, "lognormal", "predict")`, ALONE);
    medians.forEach((median, r) => near(Number(median), 2, SAME_MAXIMUM, `median ${r}`));
    const TINY = 4e-308;
    const fitted = (size: number) => {
      const data: StoredCellValue[][] = [0, 0, 0, 0, 1, 1, 1, 1].map((group, r) => [r % 2 === 0 ? 1 : 10000, 1, group * size]);
      return spilledBeside(`=SURVREG(A1:A8, B1:B8, C1:C8, "lognormal")`, data);
    };
    near(numberAt(fitted(TINY), 1, 2) * TINY, numberAt(fitted(1), 1, 2), SAME_MAXIMUM, "slope error");
  });

  it("predicts a held-out covariate whose distance from the centre overflows", () => {
    const data: StoredCellValue[][] = [
      [1, 1, 1e308],
      [4, 1, 1e308],
      [4, 1, 1.5e308],
      [16, 1, 1.5e308],
      ["", "", -1e308],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    [2, 2, 8, 8, 2 ** -7].forEach((median, r) => near(Number(medians[r]), median, SAME_MAXIMUM, `median ${r}`));
  });

  it("keeps the intercept's error finite beside a covariate near the largest number", () => {
    const table = spilledBeside(`=SURVREG({1;10000;1;10000}, {1;1;1;1}, {0;0;1e308;1e308}, "lognormal")`, ALONE);
    near(numberAt(table, 2, 2), Math.log(100) / Math.SQRT2, SAME_MAXIMUM, "intercept error");
    [3, 4, 5, 6].forEach((column) => assert.equal(typeof table[2]?.[column], "number", `column ${column}`));
    const strong = spilledBeside(`=SURVREG({1;2;10000;20000}, {1;1;1;1}, {0;0;1e308;1e308}, "lognormal")`, ALONE);
    near(numberAt(strong, 2, 1), Math.log(2) / 2, SAME_MAXIMUM, "intercept beside a strong effect");
  });

  it("predicts a far held-out covariate that has no effect", () => {
    const TINY = 1e-100;
    const data: StoredCellValue[][] = [
      [1, 1, -TINY],
      [4, 1, -TINY],
      [1, 1, TINY],
      [4, 1, TINY],
      ["", "", 1e250],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    medians.forEach((median, r) => near(Number(median), 2, SAME_MAXIMUM, `median ${r}`));
  });
});

describe("rounding in large covariate terms", () => {
  it("refuses durations on an exact line whose covariate terms cancel", () => {
    const covariates = "{0,0;300,301;600,600;900,901;1200,1200;1500,1501}";
    DISTRIBUTIONS.forEach((distribution) =>
      assert.equal(formulaValue(`=SURVREG({1;2;1;2;1;2}, {1;1;1;1;1;1}, ${covariates}, "${distribution}")`), "#NUM!", distribution),
    );
  });

  it("reports the intercept beside large centres whose shifts cancel, as the median at 0", () => {
    const K = 1e15;
    const cells: [number, number, number][] = [
      [1, -1, 0],
      [4, -1, 0],
      [0.0625, -1, 2],
      [0.25, -1, 2],
      [16, 1, 0],
      [64, 1, 0],
      [1, 1, 2],
      [4, 1, 2],
    ];
    const rows = cells.map(([duration, a, b]): StoredCellValue[] => [duration, 1, K + a, K + b]);
    const table = spilledBeside(`=SURVREG(A1:A8, B1:B8, C1:D8, "lognormal")`, rows);
    near(numberAt(table, 3, 1), Math.log(8), SAME_MAXIMUM, "intercept");
    const medians = spilledColumnBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "lognormal", "predict")`, [...rows, ["", "", 0, 0]]);
    near(Math.log(Number(medians[8])), numberAt(table, 3, 1), SAME_MAXIMUM, "log median at 0");
  });

  it("tests a slope whose coefficient and error are subnormal as it tests the same slope in units", () => {
    const durations = "{1;1.00000000000001;1.00000000000001;1.00000000000002}";
    const far = spilledBeside(`=SURVREG(${durations}, {1;1;1;1}, {-1.1e308;-1.1e308;1.1e308;1.1e308}, "lognormal")`, ALONE);
    const unit = spilledBeside(`=SURVREG(${durations}, {1;1;1;1}, {-1;-1;1;1}, "lognormal")`, ALONE);
    [3, 4].forEach((column) => near(numberAt(far, 1, column), numberAt(unit, 1, column), SAME_MAXIMUM, `column ${column}`));
  });

  it("predicts a far held-out covariate beside a tiny nonzero effect", () => {
    const data: StoredCellValue[][] = [
      [1, 1, -0.125],
      [1, 1, 0.125],
      [2, 1, 1e-307],
      [0.5, 1, -1e-307],
      ["", "", 5e307],
    ];
    const medians = spilledColumnBeside(`=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal", "predict")`, data);
    near(Number(medians[4]) / 2 ** 320, 1, SAME_MAXIMUM, "held-out median");
  });
});

describe("covariates a few units in the last place apart", () => {
  it("fits a covariate whose values differ by the smallest subnormal step", () => {
    const low = 3e-308;
    const high = 3.0000000000000007e-308;
    const later = 1 + Number.EPSILON;
    const data: StoredCellValue[][] = [low, low, low, low, low, high].map((x, r) => [r % 2 === 0 ? 1 : later, 1, x]);
    const table = spilledBeside(`=SURVREG(A1:A6, B1:B6, C1:C6, "lognormal")`, data);
    const step = Math.log1p(Number.EPSILON);
    const slope = (step - (2 * step) / 5) / (high - low);
    near(numberAt(table, 1, 1) / slope, 1, SAME_MAXIMUM, "slope");
  });
});

const MANY_COVARIATES = 64;

/** A spreadsheet column's letters, from 0 for A. */
const columnLetters = (index: number): string =>
  index < 26 ? String.fromCharCode(65 + index) : `${columnLetters(Math.floor(index / 26) - 1)}${String.fromCharCode(65 + (index % 26))}`;

/** Lognormal SURVREG on ±e_j at durations 1/2 and 2, then −v and v at 1 and `last`, v half ones and half minus
 *  ones: on log T = ln 2 · Σx exactly when `last` is 1, with many terms cancelling in v's rows. */
function manyCovariatesTable(last: number): CellValue[][] {
  const unit = (j: number, sign: number): number[] => Array.from({ length: MANY_COVARIATES }, (_, h) => (h === j ? sign : 0));
  const half = Array.from({ length: MANY_COVARIATES }, (_, h) => (h < MANY_COVARIATES / 2 ? 1 : -1));
  const rows: StoredCellValue[][] = [
    ...Array.from({ length: MANY_COVARIATES }, (_, j) => [
      [0.5, 1, ...unit(j, -1)],
      [2, 1, ...unit(j, 1)],
    ]).flat(),
    [1, 1, ...half.map((x) => -x)],
    [last, 1, ...half],
  ];
  const lastColumn = columnLetters(1 + MANY_COVARIATES);
  return spilledBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:${lastColumn}${rows.length}, "lognormal")`, rows);
}

describe("residuals a few thousand units in the last place from the line", () => {
  it("fits rows that vary on their own scale beside rows whose terms are far larger", () => {
    const durations = "{1;1.0000000001;0.9999999999;2;0.5;0.5;2}, {1;1;1;1;1;1;1}";
    const fitted = (covariates: string) => spilledBeside(`=SURVREG(${durations}, ${covariates}, "lognormal")`, ALONE);
    const original = fitted("{0,0;0,0;0,0;10000,10001;-10000,-10001;10000,9999;-10000,-9999}");
    const differenced = fitted("{0,0;0,0;0,0;10000,1;-10000,-1;10000,-1;-10000,1}");
    near(numberAt(original, 5, 1), numberAt(differenced, 5, 1), SAME_MAXIMUM, "log-likelihood");
  });

  it("refuses durations on an exact line that a single refinement leaves above rounding", () => {
    assert.equal(formulaValue(`=SURVREG({1;2;4;8}, {1;1;1;1}, {0,0;1,16100;2,32201;3,48300}, "lognormal")`), "#NUM!");
  });

  it("refuses an exact line in many covariates whose terms cancel, and fits one duration off it as its closed form", () => {
    assert.equal(manyCovariatesTable(1)[0]?.[0], "#NUM!");
    // The closed form of the fit with the last duration moved off log T = ln 2 · Σx.
    const LOG_LIKELIHOOD = 3978.201553795561;
    near(numberAt(manyCovariatesTable(1.0000000000002), MANY_COVARIATES + 3, 1), LOG_LIKELIHOOD, SAME_MAXIMUM, "log-likelihood");
  });

  it("fits one duration off the line among thousands, as its closed form", () => {
    const ROWS = 4096;
    const odd = 1.000000000001;
    const data: StoredCellValue[][] = Array.from({ length: ROWS }, (_, r) => [r === 2 ? odd : 1 + (r % 2), 1, r % 2]);
    const table = spilledBeside(`=SURVREG(A1:A${ROWS}, B1:B${ROWS}, C1:C${ROWS}, "lognormal")`, data);
    const sigma = Math.log1p(odd - 1) * Math.sqrt((1 - 2 / ROWS) / ROWS);
    near(numberAt(table, 3, 1), Math.log(sigma), SAME_MAXIMUM, "log(sigma)");
  });

  it("fits residuals a few units in the last place of the largest term, not of the terms' sum nor of ε times it, as its closed form", () => {
    // Stored cells keep every digit; a formula literal keeps fifteen, as Excel does.
    [
      [1.000000000000012, 3],
      [1.00000000000001, 7],
    ].forEach(([pair = 0, far = 0]) => {
      const cells = [1, pair, far, far].map((t, i): StoredCellValue[] => [t, 1, i < 2 ? -1 : 1]);
      const table = spilledBeside(`=SURVREG(A1:A4, B1:B4, C1:C4, "lognormal")`, cells);
      near(numberAt(table, 3, 1), Math.log(Math.log1p(pair - 1) / Math.sqrt(8)), SAME_MAXIMUM, `log(sigma) ${pair}`);
    });
  });
});

describe("a censored subject far out in two covariates", () => {
  // Its survival is flat to rounding along its own direction, so the slopes there are known only to their errors.
  const FLAT_SLOPE = 1e-6;
  const durations = "{1;4;1;4;1;4;1;4;2}, {1;1;1;1;1;1;1;1;0}";
  it("fits as the same subjects on rotated covariates, where b = 0 starts singular", () => {
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (covariates: string) => spilledBeside(`=SURVREG(${durations}, ${covariates}, "${distribution}")`, ALONE);
      const original = fitted("{-1,-1;-1,-1;-1,1;-1,1;1,-1;1,-1;1,1;1,1;1e9,1e9}");
      const rotated = fitted("{-1,0;-1,0;0,-1;0,-1;0,1;0,1;1,0;1,0;1e9,0}");
      [3, 4, 5].forEach((row) => near(numberAt(original, row, 1), numberAt(rotated, row, 1), SAME_MAXIMUM, `${distribution} row ${row}`));
      [1, 2].forEach((row) => assert.ok(Math.abs(numberAt(original, row, 1)) < FLAT_SLOPE * numberAt(original, row, 2), `${distribution} slope ${row}`));
    });
  });

  it("restarts beside the subject whose curvature is singular, not the one farthest out", () => {
    const covariates = "{-1,-1;-1,-1;-1,1;-1,1;1,-1;1,-1;1,1;1,1;1e9,1e9";
    DISTRIBUTIONS.forEach((distribution) => {
      const alone = spilledBeside(`=SURVREG(${durations}, ${covariates}}, "${distribution}")`, ALONE);
      const beside = spilledBeside(`=SURVREG({1;4;1;4;1;4;1;4;2;1e-50}, {1;1;1;1;1;1;1;1;0;0}, ${covariates};1e10,-1e10}, "${distribution}")`, ALONE);
      near(numberAt(beside, 5, 1), numberAt(alone, 5, 1), SAME_MAXIMUM, `${distribution} log-likelihood`);
    });
  });

  it("restarts beyond the far subject beside more ordinary censored subjects than covariates", () => {
    const durations = "{1;4;1;4;1;4;1;4;2;3;3;3}, {1;1;1;1;1;1;1;1;0;0;0;0}";
    const tail = ";1,-1;-1,1;1,1}";
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (covariates: string) => spilledBeside(`=SURVREG(${durations}, ${covariates}, "${distribution}")`, ALONE);
      const original = fitted(`{-1,-1;-1,-1;-1,1;-1,1;1,-1;1,-1;1,1;1,1;1e9,1e9${tail}`);
      const rotated = fitted("{-1,0;-1,0;0,-1;0,-1;0,1;0,1;1,0;1,0;1e9,0;0,1;0,-1;1,0}");
      near(numberAt(original, 5, 1), numberAt(rotated, 5, 1), SAME_MAXIMUM, distribution);
    });
  });

  it("restarts beyond censored subjects far out in exactly opposing directions, holding only those still strong", () => {
    const FAR = 5e11;
    const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => [a, b]));
    const events = corners.flatMap((x) => [1, 1, 1, 1, 1, 1, 1, 16].map((t): number[] => [t, 1, ...x]));
    const rows = [...events, [1e-5, 0, FAR, FAR], [1e-5, 0, -FAR, -FAR]];
    const half = ([t = 0, e = 0, a = 0, b = 0]: number[]): StoredCellValue[] => [t, e, (a + b) / 2, (a - b) / 2];
    const n = rows.length;
    const fitted = (cells: StoredCellValue[][]) => spilledBeside(`=SURVREG(A1:A${n}, B1:B${n}, C1:D${n}, "lognormal")`, cells);
    near(numberAt(fitted(rows), 5, 1), numberAt(fitted(rows.map(half)), 5, 1), SAME_MAXIMUM, "lognormal");
  });
});

describe("censored subjects far out in several directions or copies", () => {
  it("restarts beyond far censored subjects repeated many times, holding each direction once", () => {
    // Enough copies that a solve over every strong subject, not one per covariate, would not finish.
    const COPIES = 2048;
    const events: StoredCellValue[][] = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [1, 4].map((t): StoredCellValue[] => [t, 1, a, b])));
    const n = events.length + COPIES;
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (rows: StoredCellValue[][]) => spilledBeside(`=SURVREG(A1:A${n}, B1:B${n}, C1:D${n}, "${distribution}")`, rows);
      const rowsOf = (map: (row: StoredCellValue[]) => StoredCellValue[], far: StoredCellValue[]) => [
        ...events.map(map),
        ...Array.from({ length: COPIES }, () => far),
      ];
      const rotate = ([t = 0, e = 0, a = 0, b = 0]: StoredCellValue[]): StoredCellValue[] => [t, e, (Number(a) + Number(b)) / 2, (Number(a) - Number(b)) / 2];
      const original = fitted(rowsOf((row) => row, [2, 0, 1e9, 1e9]));
      const rotated = fitted(rowsOf(rotate, [2, 0, 1e9, 0]));
      near(numberAt(original, 5, 1), numberAt(rotated, 5, 1), SAME_MAXIMUM, distribution);
    });
  });

  it("restarts beyond censored subjects far out in two independent directions", () => {
    const units = [0, 1, 2, 3].flatMap((j) => [1, -1].map((sign) => [0, 1, 2, 3].map((h) => (h === j ? sign : 0))));
    const covariates = [...units.flatMap((x) => [x, x]), [1e9, 1e9, 0, 0], [0, 0, 1e9, 1e9]];
    const rowsOf = (map: (x: number[]) => number[]): StoredCellValue[][] =>
      covariates.map((x, r) => [r < units.length * 2 ? 1 + 3 * (r % 2) : 2, r < units.length * 2 ? 1 : 0, ...map(x)]);
    const rotate = ([a = 0, b = 0, c = 0, d = 0]: number[]): number[] => [a + b, a - b, c + d, c - d];
    const n = covariates.length;
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (rows: StoredCellValue[][]) => spilledBeside(`=SURVREG(A1:A${n}, B1:B${n}, C1:F${n}, "${distribution}")`, rows);
      near(numberAt(fitted(rowsOf((x) => x)), 7, 1), numberAt(fitted(rowsOf(rotate)), 7, 1), SAME_MAXIMUM, distribution);
    });
  });

  it("restarts beyond censored subjects far out in opposing, non-orthogonal directions", () => {
    const FAR = 1e9;
    const corners = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a, b, c])));
    const events = corners.length * 2;
    // The second subject leans back on the first by more as its third covariate shrinks.
    [FAR, FAR / 10].forEach((lift) => {
      const covariates = [...corners.flatMap((x) => [x, x]), [FAR, FAR, 0], [-FAR, -FAR, lift]];
      const rowsOf = (map: (x: number[]) => number[]): StoredCellValue[][] =>
        covariates.map((x, r) => [r < events ? 1 + 3 * (r % 2) : 2, r < events ? 1 : 0, ...map(x)]);
      // An invertible change that makes the two censored directions orthogonal.
      const orthogonal = ([a = 0, b = 0, c = 0]: number[]): number[] => [(a + b) / 2 + (FAR / lift) * c, (a - b) / 2, c];
      const n = covariates.length;
      DISTRIBUTIONS.forEach((distribution) => {
        const fitted = (rows: StoredCellValue[][]) => spilledBeside(`=SURVREG(A1:A${n}, B1:B${n}, C1:E${n}, "${distribution}")`, rows);
        near(numberAt(fitted(rowsOf((x) => x)), 6, 1), numberAt(fitted(rowsOf(orthogonal)), 6, 1), SAME_MAXIMUM, `${distribution} ${lift}`);
      });
    });
  });
  it("restarts beyond parallel censored subjects of different lengths, holding the stricter", () => {
    const durations = "{1;4;1;4;1;4;1;4;2;2}, {1;1;1;1;1;1;1;1;0;0}";
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (covariates: string) => spilledBeside(`=SURVREG(${durations}, ${covariates}, "${distribution}")`, ALONE);
      const original = fitted("{-1,-1;-1,-1;-1,1;-1,1;1,-1;1,-1;1,1;1,1;1e11,1e11;1e9,1e9}");
      const rotated = fitted("{-1,0;-1,0;0,-1;0,-1;0,1;0,1;1,0;1,0;1e11,0;1e9,0}");
      near(numberAt(original, 5, 1), numberAt(rotated, 5, 1), SAME_MAXIMUM, distribution);
    });
  });
});

describe("rescaling where a covariate's spread is near the largest number", () => {
  // Ten censored subjects at 1.7e11 of the events' spread out: the same fit on covariates divided by 1e297.
  const SHRINK = 1e297;
  // Its rescaling is clamped to keep the spread finite, so it settles to Newton's tolerance in other units, and the
  // error (a curvature) and a median 1.7e11 spreads out (a slope times that) differ well above it.
  const SETTLED = 1e-6;
  const rowsOf = (scale: number): StoredCellValue[][] => [
    [1, 1, -scale],
    [4, 1, -scale],
    [1, 1, scale],
    [4, 1, scale],
    ...Array.from({ length: 10 }, (): StoredCellValue[] => [2, 0, 1.7e11 * scale]),
    ["", "", 1.7e11 * scale],
  ];
  it("settles as on the shrunken covariates, in the likelihood, the slope's error and a censored subject's median", () => {
    const formula = `=SURVREG(A1:A14, B1:B14, C1:C14, "lognormal")`;
    const [far, shrunk] = [SHRINK, 1].map((scale) => spilledBeside(formula, rowsOf(scale)));
    near(numberAt(far ?? [], 3, 1), numberAt(shrunk ?? [], 3, 1), SAME_MAXIMUM, "log-likelihood");
    near((numberAt(far ?? [], 1, 2) * SHRINK) / numberAt(shrunk ?? [], 1, 2), 1, SETTLED, "slope error");
    const [farMedian, shrunkMedian] = [SHRINK, 1].map(
      (scale) => spilledColumnBeside(formula.replace(")", ', "predict")').replaceAll("14", "15"), rowsOf(scale))[14],
    );
    near(Number(farMedian) / Number(shrunkMedian), 1, SETTLED, "median");
  });
});

describe("which residuals set the scale", () => {
  it("refuses events on an exact line beside a subject censored just below it", () => {
    DISTRIBUTIONS.forEach((distribution) =>
      assert.equal(formulaValue(`=SURVREG({1;2;4;8;16;0.999999999999}, {1;1;1;1;1;0}, {0;1;2;3;4;0}, "${distribution}")`), "#NUM!", distribution),
    );
  });

  it("refuses an exact geometric line, whatever the row order, where rounding in the fitted level reaches the centre rows", () => {
    const rows = [
      [10, 1],
      [10, 1],
      [1, 0],
      [100, 2],
    ];
    [rows, [...rows].reverse(), [rows[2], rows[0], rows[3], rows[1]]].forEach((order) => {
      const durations = order.map((row) => row?.[0]).join(";");
      const covariates = order.map((row) => row?.[1]).join(";");
      DISTRIBUTIONS.forEach((distribution) =>
        assert.equal(formulaValue(`=SURVREG({${durations}}, {1;1;1;1}, {${covariates}}, "${distribution}")`), "#NUM!", `${distribution} ${durations}`),
      );
    });
  });

  it("scales by the censored subjects where the events' residuals are equal, as the Weibull's closed form", () => {
    // By symmetry the shape solves z = 1 + e^(−z) with z = ρ·log 2, a contraction that settles in these steps.
    const STEPS = 100;
    const z = Array.from({ length: STEPS }).reduce<number>((value) => 1 + Math.exp(-value), 1);
    const table = spilledBeside(`=SURVREG({1;4;4;4}, {1;1;0;0}, {-1,-1;1,1;-1,1;1,-1}, "weibull")`, ALONE);
    [1, 2].forEach((row) => near(numberAt(table, row, 1), Math.log(2) / 2, SAME_MAXIMUM, `slope ${row}`));
    near(numberAt(table, 4, 1), Math.log(z / Math.log(2)), SAME_MAXIMUM, "log(rho)");
  });

  it("refuses an exact line whose covariate terms cancel, in either form of the design", () => {
    ["{0,0;1000,1001;1000,999;-2000,-2000}", "{0,0;1000,1;1000,-1;-2000,0}"].forEach((covariates) =>
      DISTRIBUTIONS.forEach((distribution) =>
        assert.equal(formulaValue(`=SURVREG({1;2;0.5;1}, {1;1;1;1}, ${covariates}, "${distribution}")`), "#NUM!", `${distribution} ${covariates}`),
      ),
    );
  });

  it("fits pairs 2e-10 apart in log time beside covariate terms of 1e4, as its closed form", () => {
    // The pairs' differences sit beside log times near log 4, so they are known only to about a part in 1e6.
    const PAIR_ROUNDING = 1e-5;
    const durations = "{1;1.0000000002;1;1.0000000002;4;4.0000000008;4;4.0000000008}, {1;1;1;1;1;1;1;1}";
    const low = Math.log1p(1.0000000002 - 1);
    const high = Math.log1p((4.0000000008 - 4) / 4);
    const logSigma = Math.log((low * low + high * high) / 8) / 2;
    const designs = [
      "10000,9999;10000,9999;-10000,-10001;-10000,-10001;10000,10001;10000,10001;-10000,-9999;-10000,-9999",
      "10000,-1;10000,-1;-10000,-1;-10000,-1;10000,1;10000,1;-10000,1;-10000,1",
    ];
    designs.forEach((covariates) => {
      const table = spilledBeside(`=SURVREG(${durations}, {${covariates}}, "lognormal")`, ALONE);
      near(numberAt(table, 4, 1), logSigma, PAIR_ROUNDING, `log(sigma) ${covariates}`);
    });
  });

  it("fits a residual off an exact event line beside a censored subject whose own terms cancel, as on rotated covariates", () => {
    const durations = "{1;2;2;4;2.00002;2}, {1;1;1;1;0;0}";
    DISTRIBUTIONS.forEach((distribution) => {
      const fitted = (covariates: string) => spilledBeside(`=SURVREG(${durations}, ${covariates}, "${distribution}")`, ALONE);
      const original = fitted("{-1,-1;-1,1;1,-1;1,1;0,0;1e10,-1e10}");
      const rotated = fitted("{-2,0;0,-2;0,2;2,0;0,0;0,2e10}");
      near(numberAt(original, 5, 1), numberAt(rotated, 5, 1), SAME_MAXIMUM, distribution);
    });
  });
});

describe("rescaling where a covariate's spread is subnormal", () => {
  it("settles as on an affine copy of the covariates, where the first fit's rescaling would leave the spread subnormal", () => {
    const durations: StoredCellValue[] = [1, 1.00000000000001, 1, 1.00000000000001, 1];
    const events: StoredCellValue[] = [1, 1, 1, 1, 0];
    const fitted = (covariates: number[]) =>
      spilledBeside(
        `=SURVREG(A1:A5, B1:B5, C1:C5, "lognormal")`,
        durations.map((duration, r) => [duration, events[r] ?? 0, covariates[r] ?? 0]),
      );
    const low = 2.9999999999999686e-308;
    const high = 3.0000000000000318e-308;
    const subnormal = fitted([low, low, high, high, 3.0031620201333842e-308]);
    const affine = fitted([-1, -1, 1, 1, 1e11]);
    [4, 5].forEach((row) => near(numberAt(subnormal, row, 1), numberAt(affine, row, 1), SAME_MAXIMUM, `row ${row}`));
    near(numberAt(subnormal, 1, 3), numberAt(affine, 1, 3), SAME_MAXIMUM, "slope z");
  });
});

describe("the gradient of nearly parallel covariates", () => {
  it("fits a censored subject along their narrow direction, as the closed form φ(z)/Φ(z) = 8z/(K² + 1)", () => {
    // K = 8e9 event spreads along x1 − x2; z solves the closed form, and the median is e^(z·ln 1e34).
    const Z = 8.990095792426123;
    const SLOPE_ERROR = 76498.876;
    const TOLERANCE = 1e-6;
    const pairs: [number, number][] = [
      [-1.00002, -0.99998],
      [-0.99998, -1.00002],
      [0.99998, 1.00002],
      [1.00002, 0.99998],
    ];
    const events = pairs.flatMap(([a, b]): StoredCellValue[][] => [
      [1e-34, 1, a, b],
      [1e34, 1, a, b],
    ]);
    const rows: StoredCellValue[][] = [...events, [1, 0, 160000, -160000]];
    const medians = spilledColumnBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "lognormal", "predict")`, rows);
    nearRelative(medians[8], Math.exp(Z * Math.log(1e34)), TOLERANCE, "censored median");
    const table = spilledBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "lognormal")`, rows);
    [1, 2].forEach((row) => nearRelative(numberAt(table, row, 2), SLOPE_ERROR, TOLERANCE, `slope error ${row}`));
  });

  it("settles a loglogistic fit through a censored subject far along their narrow direction, not while it creeps", () => {
    // From the symmetric design's reduced score equation, to about four digits; the creeping stop gave SEs near 0.88.
    const SLOPE_ERROR = 1894.4;
    const MEDIAN = 4.1076e11;
    const TOLERANCE = 1e-3;
    const pairs: [number, number][] = [
      [-1.00001, -0.99999],
      [-0.99999, -1.00001],
      [0.99999, 1.00001],
      [1.00001, 0.99999],
    ];
    const events = pairs.flatMap(([a, b]): StoredCellValue[][] => [
      [0.5, 1, a, b],
      [2, 1, a, b],
    ]);
    const rows: StoredCellValue[][] = [...events, [1, 0, 1e9, -1e9]];
    const table = spilledBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "loglogistic")`, rows);
    [1, 2].forEach((row) => nearRelative(numberAt(table, row, 2), SLOPE_ERROR, TOLERANCE, `slope error ${row}`));
    const medians = spilledColumnBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "loglogistic", "predict")`, rows);
    nearRelative(medians[8], MEDIAN, TOLERANCE, "censored median");
  });
});

/** The censored median of a fit on (±δ, ∓δ) at duration 1, (1, 1) and (−1, −1) at `low` and `high`, and a subject
 *  censored at 1 and (6e9, −6e9). */
function narrowDirectionMedian(distribution: string, offset: number, low: number, high: number): CellValue | undefined {
  const rows: StoredCellValue[][] = [
    [1, 1, offset, -offset],
    [1, 1, -offset, offset],
    [low, 1, 1, 1],
    [high, 1, 1, 1],
    [low, 1, -1, -1],
    [high, 1, -1, -1],
    [1, 0, 6e9, -6e9],
  ];
  return spilledColumnBeside(`=SURVREG(A1:A7, B1:B7, C1:D7, "${distribution}", "predict")`, rows)[6];
}

describe("the laws' derivatives near u = 0", () => {
  it("takes the log-logistic event's derivative as −tanh(u/2), as the closed form h·tanh(h/2) = 1.5, z·e^z = (6e9/2e-5)²", () => {
    const MEDIAN = 4.135280241946e252;
    nearRelative(narrowDirectionMedian("loglogistic", 0.00002, 1e-8, 1e8), MEDIAN, 1e-9, "censored median");
  });

  it("takes the Weibull event's derivative as −expm1(u), as the closed form z·e^z = (6e9/1e-5)²/2", () => {
    // The closed form to about six digits; 1 − e^u gave 2.31198e218.
    const MEDIAN = 2.302273824584e218;
    const TOLERANCE = 1e-5;
    nearRelative(narrowDirectionMedian("weibull", 0.00001, 1.0131939751311856e-9, 188.4703419549846), MEDIAN, TOLERANCE, "censored median");
  });
});

describe("nearly parallel covariates, with each subject's u formed once in double", () => {
  it("answers from each subject's u formed once in double, short of the closed form where that rounding decides it", () => {
    // Outside the contract and pinned: the closed form's median is 1.04041213e279 and its errors 90814.123; the events'
    // u, each rounded once, lose the displacement along x1 − x2 that a far censored subject turns on.
    const MEDIAN = 1.0285390169151939e279;
    const SLOPE_ERROR = 90714.74383025766;
    const TOLERANCE = 1e-6;
    const pairs: [number, number][] = [
      [-1.00001, -0.99999],
      [1.00001, 0.99999],
      [-0.99999, -1.00001],
      [0.99999, 1.00001],
    ];
    const events = pairs.flatMap(([a, b]): StoredCellValue[][] => [
      [1e-25, 1, a, b],
      [1e25, 1, a, b],
    ]);
    const rows: StoredCellValue[][] = [...events, [1, 0, 5e9, -5e9]];
    const medians = spilledColumnBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "lognormal", "predict")`, rows);
    nearRelative(medians[8], MEDIAN, TOLERANCE, "censored median");
    const table = spilledBeside(`=SURVREG(A1:A9, B1:B9, C1:D9, "lognormal")`, rows);
    [1, 2].forEach((row) => nearRelative(numberAt(table, row, 2), SLOPE_ERROR, TOLERANCE, `slope error ${row}`));
  });

  it("reports the slopes' errors over many repeated rows, as the closed form σ/(2√n)·√(1 + ε⁻²)", () => {
    // x1 = a + εb, x2 = a − εb with independent signs a, b; σ = ln 2.
    const EPSILON = 1e-5;
    const REPEATS = 1000;
    const TOLERANCE = 1e-6;
    const block = [1, 4].flatMap((duration) =>
      [
        [-1, -1],
        [1, 1],
        [-1, 1],
        [1, -1],
      ].map(([a = 0, b = 0]): StoredCellValue[] => [duration, 1, a + EPSILON * b, a - EPSILON * b]),
    );
    const rows = Array.from({ length: REPEATS }, () => block).flat();
    const table = spilledBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:D${rows.length}, "lognormal")`, rows);
    const expected = (Math.LN2 / (2 * Math.sqrt(rows.length))) * Math.sqrt(1 + EPSILON ** -2);
    [1, 2].forEach((row) => nearRelative(numberAt(table, row, 2), expected, TOLERANCE, `slope error ${row}`));
  });
});

describe("the stop through far parameters and tails", () => {
  it("settles where the parameters are far below 1, as lifelines", () => {
    // lifelines 0.30.3 WeibullAFTFitter, beyond the scope and pinned; Newton stopped after one step while the stop was relative to θ.
    const table = spilledBeside(`=SURVREG({1;4;4;16;2}, {1;1;1;1;0}, {-1;-1;1;1;-2E11}, "weibull")`, ALONE);
    near(numberAt(table, 4, 1), -11.293267421348, SAME_MAXIMUM, "log-likelihood");
    near(numberAt(table, 3, 1), 0.107356520355, SAME_MAXIMUM, "log(rho)");
  });

  it("settles through a censored subject's tail, as the closed form φ(z)/Φ(z) = 4z/K² of symmetric events", () => {
    // The slope's standard error moves by a percent for a step of a millionth of a millionth of it there. The second
    // case, 1E11 out, is beyond the scope and pinned.
    // Each value's tolerance is the share its last given digit carries.
    const cases: [string, number, number, number][] = [
      ["{0.1;10;0.1;10;1}, {1;1;1;1;0}, {-1;-1;1;1;1.2E9}", 439364583.654, 0.1323251125, 1e-8],
      ["{1;4;1;4;2}, {1;1;1;1;0}, {-1;-1;1;1;1E11}", 1553.18898, 0.03590337, 1e-7],
    ];
    cases.forEach(([args, median, error, digits]) => {
      const medians = spilledColumnBeside(`=SURVREG(${args}, "lognormal", "predict")`, ALONE);
      nearRelative(medians[4], median, digits, `${args} median`);
      nearRelative(spilledBeside(`=SURVREG(${args}, "lognormal")`, ALONE)[1]?.[2], error, digits, `${args} slope error`);
    });
  });
});

// Each covariate's own block of four events, every slope ln 4 and the intercept ln 2 less the shift's effects.
const BLOCK: [number, number][] = [
  [0.25, -1],
  [1, -1],
  [4, 1],
  [16, 1],
];

/** The medians a fit of `width` blocks, each covariate shifted by `shift`, predicts at the rows `predicted`. */
const FACTORIAL_SIGNS: [number, number][] = [
  [-1, -1],
  [-1, -1],
  [-1, 1],
  [-1, 1],
  [1, -1],
  [1, -1],
  [1, 1],
  [1, 1],
];

/** The predicted medians of a lognormal fit on a 2×2 factorial design at ±spread, each cell observed twice. */
function factorialMedians(durations: readonly number[], spread: number, predicted: readonly number[][]): CellValue[] {
  const fitted = FACTORIAL_SIGNS.map(([a, b], i): StoredCellValue[] => [durations[i] ?? 1, 1, a * spread, b * spread]);
  const rows = [...fitted, ...predicted.map((xs): StoredCellValue[] => ["", "", ...xs])];
  return spilledColumnBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:D${rows.length}, "lognormal", "predict")`, rows).slice(fitted.length);
}

describe("medians from exact products of the slopes", () => {
  it("answers a median whose slopes in the covariates' units pass the largest number", () => {
    const durations = [2 ** -20, 2 ** -18, 1, 4, 1, 4, 2 ** 20, 2 ** 22];
    factorialMedians(durations, 2.5e-308, [
      [100, -100],
      [-100, 100],
    ]).forEach((median, i) => nearRelative(median, 2, SAME_MAXIMUM, `prediction ${i}`));
  });

  it("keeps the remainder of products that nearly cancel", () => {
    // Equal slopes ln 4 and intercept ln 2: covariates summing to 1 give e^(ln 2 + ln 4) = 8.
    const EIGHT = 8;
    const durations = [0.0625, 0.25, 1, 4, 1, 4, 16, 64];
    factorialMedians(durations, 1, [
      [1e15, -999999999999999],
      [-999999999999999, 1e15],
    ]).forEach((median, i) => nearRelative(median, EIGHT, SAME_MAXIMUM, `prediction ${i}`));
  });

  it("answers the largest number for a log past it by less than the rounding of its products", () => {
    const durations = [0.0625, 0.25, 1, 4, 1, 4, 16, 64];
    const [median] = factorialMedians(durations, 1e-17, [[1e308, -9.999999999999998e307]]);
    assert.equal(median, Number.MAX_VALUE);
  });
});

function blockMedians(width: number, shift: number, predicted: readonly number[][]): CellValue[] {
  const fitted = Array.from({ length: width }, (_, j) =>
    BLOCK.map(([duration, x]): StoredCellValue[] => [duration, 1, ...Array.from({ length: width }, (_value, h) => (h === j ? x : 0) + shift)]),
  ).flat();
  const rows = [...fitted, ...predicted.map((xs): StoredCellValue[] => ["", "", ...xs])];
  const lastColumn = String.fromCharCode("C".charCodeAt(0) + width - 1);
  return spilledColumnBeside(`=SURVREG(A1:A${rows.length}, B1:B${rows.length}, C1:${lastColumn}${rows.length}, "lognormal", "predict")`, rows).slice(
    fitted.length,
  );
}

describe("medians near the largest number", () => {
  it("answers a median whose terms near the largest number cancel, in either order", () => {
    const signs = [
      [1, 1, -1, -1],
      [1, -1, 1, -1],
      [-1, -1, 1, 1],
    ];
    blockMedians(
      4,
      0,
      signs.map((sign) => sign.map((s) => s * 1e308)),
    ).forEach((median, i) => nearRelative(median, 2, SAME_MAXIMUM, `prediction ${i}`));
  });

  it("answers a median whose products pass the largest number before they cancel", () => {
    blockMedians(2, 0, [
      [1.5e308, -1.5e308],
      [-1.5e308, 1.5e308],
    ]).forEach((median, i) => nearRelative(median, 2, SAME_MAXIMUM, `prediction ${i}`));
  });

  it("keeps the centre a far covariate rounds away, as at the centre itself", () => {
    // Shifted by 1, the intercept is ln 2 − 2·ln 4: the median at x = (1e20, −1e20) is that of (0, 0), 1/8.
    const EIGHTH = 0.125;
    blockMedians(2, 1, [
      [1e20, -1e20],
      [-1e20, 1e20],
      [0, 0],
    ]).forEach((median, i) => nearRelative(median, EIGHTH, SAME_MAXIMUM, `prediction ${i}`));
  });

  it("answers a representable median in either order of the rows, where its log rounds past the largest", () => {
    const rows = ["1E-295", "2E-295", "1.7976931348622E308", "1.7976931348622E308"];
    const xs = [0, 0, 1, 1];
    const medians = (order: number[]) =>
      spilledColumnBeside(
        `=SURVREG({${order.map((i) => rows[i]).join(";")}}, {1;1;1;1}, {${order.map((i) => xs[i]).join(";")}}, "lognormal", "predict")`,
        ALONE,
      );
    const forward = medians([0, 1, 2, 3]);
    const reversed = medians([3, 2, 1, 0]).reverse();
    forward.forEach((median, i) => {
      assert.equal(typeof median, "number", `row ${i}: ${String(median)}`);
      assert.ok(Number.isFinite(Number(median)), `row ${i}: ${String(median)}`);
      assert.ok(Math.abs(Number(median) / Number(reversed[i]) - 1) < SAME_MAXIMUM, `row ${i}: ${String(median)} against ${String(reversed[i])}`);
    });
  });
});

describe("censored subjects at the edge of rounding and many subjects", () => {
  it("settles where a censored subject far out sits on the edge of the likelihood's rounding, as on shrunken covariates", () => {
    const cases: [string, number][] = [
      ["weibull", 5e10],
      ["loglogistic", 1e11],
    ];
    cases.forEach(([distribution, far]) => {
      const fitted = (unit: number) =>
        spilledBeside(`=SURVREG({1;4;4;16;2}, {1;1;1;1;0}, {${[-1, -1, 1, 1, -far].map((x) => x / unit).join(";")}}, "${distribution}")`, ALONE);
      near(numberAt(fitted(1), 4, 1), numberAt(fitted(far), 4, 1), SAME_MAXIMUM, distribution);
      near(numberAt(fitted(1), 1, 3), numberAt(fitted(far), 1, 3), SAME_MAXIMUM, `${distribution} slope z`);
    });
  });

  it("sums the likelihood of many subjects without accumulating rounding, as its closed form 0", () => {
    // Two groups with the same log-time spread around their medians: σ is half the gap, and the log-likelihood is 0.
    const ROWS = 10000;
    const LIKELIHOOD_TOLERANCE = 1e-11;
    const cells = Array.from({ length: ROWS }, (_, i): StoredCellValue[] => [i < ROWS / 2 ? 0.08901605491595148 : 0.657744623479457, 1, i % 2 === 0 ? -1 : 1]);
    const table = spilledBeside(`=SURVREG(A1:A${ROWS}, B1:B${ROWS}, C1:C${ROWS}, "lognormal")`, cells);
    assert.ok(Math.abs(Number(numberAt(table, 4, 1))) < LIKELIHOOD_TOLERANCE, `${numberAt(table, 4, 1)}`);
  });
});
