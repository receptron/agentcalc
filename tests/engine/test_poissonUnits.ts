// POISSON.REG in any units of x: it is GLM's Poisson fit over every x at a power of two near 1, so an x times s answers
// its coefficient divided by s, its error by |s|, and the same z, p and verdict, including counts near either end of
// the doubles.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SCALES = [1e-12, 1e-3, 3, -2, 1e12, 1e150, 1e-150];
// Each scaled fit is the unit one up to a few roundings.
const RELATIVE_TOLERANCE = 1e-9;
// A z near 0 in the unit fit is compared by its distance instead.
const ABSOLUTE_TOLERANCE = 1e-9;
// #511's strata, split by x = −s against +s.
const STRATA = [0, 0, 1, 1, 1, 0];
// A count of 0 where x is set and counts elsewhere: the slope runs to −∞. Half a unit as well, where the mean at that
// row reaches the smallest double before the fit stops.
const SEPARATED_COUNTS = [0, 1, 1];
const SEPARATED_UNITS = [1, 0.5, ...SCALES];
// A count near the smallest double beside counts of 1: its mean is that count, μ = e^(slope·s).
const TINY_COUNT = 2e-309;
const TINY_COUNT_UNITS = [1, 4, 5, 6, 16];
// Counts below the smallest normal double, in the ratio 1:2:3, at one x: their mean is the middle one.
const SUBNORMAL_COUNT = 5e-310;
const SUBNORMAL_UNITS = [1, 2, 3, 4, 16, 0.5];
// Two groups of equal size whose x differ by this share, and their counts.
const GROUP_SHARE = 1.001;
const NEAR_EQUAL_SHARE = 1.0009;
// x for equal counts without a constant, repeated and summing to 0: the slope is 0 in any units.
const BALANCED_X = [1, 1, 1, -2, -1];
const BALANCED_UNITS = [1, 0.1, 3];
// x for counts near the largest double without a constant, three rows at +s and two at −s: e^(s·slope) is the count
// over 3 up to a share far below rounding, and s times its error is 1/√count.
const UNEVEN_X = [1, 1, 1, -1, -1];
// Counts near the largest double at one small negative x, beside a zero count at x = 1: the first move passes the
// doubles though e^(x·slope) is the count.
const OVERSIZED_COUNT = 1.7e308;
const OVERSIZED_X = -0.143;
const OVERSIZED_ROWS = 3;
// A count far below a huge one at the same x, beside a huge one at −x: the score balances at 2t² − SMALL_BESIDE·t − 1 = 0.
const SMALL_BESIDE = 1000;
const HUGE_COUNT = 1e30;
// Counts whose fitted means or squared residuals reach past the doubles.
const SMALL_COUNT = 1e-200;
// Rows after a first count whose fit puts x1 at −800, so that row's Pearson part is y²·e^800.
const PAST_LARGEST_TAIL = [
  [Math.exp(8), -0.01],
  [1, 0],
];
const PAST_LARGEST_COUNT = 2.5678226106007137e-20;
const BELOW_LARGEST_COUNT = 2.5678226106007e-20;
// y²·e^800 at BELOW_LARGEST_COUNT is the largest double less a share of about 7.6e-16 (mpmath).
const BELOW_LARGEST_SHARE = 1e-14;
const LARGE_COUNT = 1e200;
const LARGEST_EQUAL_COUNT = 1e308;
// A table whose first fitted mean is near 6E-320 against a count of 1E-10: the residual's ratio to it passes the
// doubles though its square over the mean does not.
const TINY_MEAN_TABLE = [
  [1e-10, 1],
  [1556.1965278271534, -0.01],
  [1, 0],
];
// Rows [y, x1, x2] where a count near the largest double sits beside a tiny x1 whose fitted mean is far below it:
// x1 marks only the first two rows, so its slope runs to −∞ when both counts are 0, and meets ln(count) / x1 when the
// second is SMALL_SECOND_COUNT.
const BESIDE_HUGE_X = 1e-120;
const SMALL_SECOND_COUNT = 1e-110;
const SPREAD_ROWS = 10;
const SPREAD_X = 0.25;
const besideHuge = (second: number): number[][] => [
  [0, 1, 0],
  [second, BESIDE_HUGE_X, 0],
  [LARGEST_EQUAL_COUNT, 0, 0],
  [0, 0, 1],
  [0, 0, -0.1],
  ...Array.from({ length: SPREAD_ROWS }, () => [0, 0, SPREAD_X]),
];
// A count beside it at this share of it, so the counts are not all equal.
const UNEQUAL_SHARE = 1.5;
// Generated tables: how many, the largest count, and how often a count or an x is 0.
const GENERATED_TABLES = 40;
const LARGEST_COUNT = 8;
const ZERO_SHARE = 0.15;
const SEED = Number(process.env["POISSON_UNITS_SEED"] ?? Date.now() % 1_000_000);
// A design whose columns, each scaled to unit length, span less than this volume is nearly collinear: its fit moves with
// units by its condition number times the rounding, past the tolerance (#720), so only GLM's answer is held for it.
const MIN_DESIGN_VOLUME = 1e-4;
// A fit whose x terms span more than this in η has a row whose mean is below e^−span of another's: its information is
// nearly singular, and its answer moves with units past the tolerance (#720) however its design stands.
const MAX_PREDICTOR_SPAN = 10;

/** How far the fit's x terms move η across the rows: Σ |coefficient| · the column's largest |x|. */
const predictorSpan = (table: CellValue[][], rows: readonly number[][]): number =>
  table
    .filter((cells) => String(cells[0]).startsWith("x"))
    .reduce((total, cells, at) => total + Math.abs(Number(cells[1])) * Math.max(...rows.map((cells) => Math.abs(cells[at + 1] ?? 0))), 0);

/** The determinant of a small square matrix, by cofactors along its first row. */
const determinant = (matrix: readonly (readonly number[])[]): number =>
  (matrix[0] ?? []).reduce(
    (total, value, column) => total + (column % 2 === 0 ? 1 : -1) * value * determinant(matrix.slice(1).map((line) => line.filter((_, at) => at !== column))),
    matrix.length === 0 ? 1 : 0,
  );

/** The squared volume its columns span, each scaled to unit length: 1 for orthogonal columns, 0 for dependent ones. */
function designVolume(rows: readonly number[][], constant: boolean): number {
  const columns = [...(constant ? [rows.map(() => 1)] : []), ...(rows[0] ?? []).slice(1).map((_, at) => rows.map((cells) => cells[at + 1] ?? 0))];
  const lengths = columns.map((column) => Math.hypot(...column));
  if (lengths.some((length) => length === 0)) return 0;
  return determinant(
    columns.map((left, i) =>
      columns.map((right, j) => left.reduce((total, value, at) => total + value * (right[at] ?? 0), 0) / ((lengths[i] ?? 1) * (lengths[j] ?? 1))),
    ),
  );
}

const isNear = (value: number, reference: number): boolean =>
  Math.abs(value - reference) <= Math.max(RELATIVE_TOLERANCE * Math.abs(reference), ABSOLUTE_TOLERANCE);

const row = (table: CellValue[][], label: string): CellValue[] => table.find((cells) => cells[0] === label) ?? [];

/** Each x row's coefficient times s, error times |s|, z times sign(s) and p against the unit table's; the verdict alike. */
function expectScaled(scaled: CellValue[][], unit: CellValue[][], scale: number, where: string): void {
  assert.equal(String(scaled[0]?.[0]).startsWith("#"), String(unit[0]?.[0]).startsWith("#"), `${where}: verdict`);
  unit
    .filter((cells) => String(cells[0]).startsWith("x"))
    .forEach((reference) => {
      const cells = row(scaled, String(reference[0]));
      const factors = [scale, Math.abs(scale), Math.sign(scale), 1];
      factors.forEach((factor, k) => {
        const [value, expected] = [cells[k + 1], reference[k + 1]];
        assert.ok(
          typeof value === "number" && typeof expected === "number" && isNear(value * factor, expected),
          `${where} ${reference[0]}[${k + 1}]: ${value} against ${expected}`,
        );
      });
    });
}

/** The formula's table over rows whose x columns (after the count) are times `scale`, against the unit one's. */
function expectUnitFree(formula: string, rows: number[][], where: string): void {
  const at = (scale: number): CellValue[][] =>
    spilledBeside(
      formula,
      rows.map(([y = 0, ...xs]) => [y, ...xs.map((x) => x * scale)]),
    );
  const unit = at(1);
  SCALES.forEach((scale) => expectScaled(at(scale), unit, scale, `${where} at ${scale}`));
}

/** A table's x1 row as [coefficient, error, z]. */
const x1Of = (formula: string, rows: number[][]): number[] => row(spilledBeside(formula, rows), "x1").slice(1, 4).map(Number);

describe("POISSON.REG in any units of x", () => {
  it("answers #511's strata in any units, with and without a constant", () => {
    const rows = STRATA.map((y, at) => [y, at < STRATA.length / 2 ? -1 : 1]);
    ["FALSE", "TRUE"].forEach((constant) => expectUnitFree(`=POISSON.REG(A1:A6,B1:B6,${constant})`, rows, `strata ${constant}`));
  });

  it("is #NUM! for a column whose rows with counts are all 0, whatever its units", () => {
    ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'].forEach((formula) =>
      SEPARATED_UNITS.forEach((scale) =>
        assert.equal(
          spilledBeside(
            `=${formula}`,
            SEPARATED_COUNTS.map((y, at) => [y, at === 0 ? scale : 0]),
          )[0]?.[0],
          "#NUM!",
          `${formula} at ${scale}`,
        ),
      ),
    );
  });
});

describe("POISSON.REG's counts near the smallest double, in any units of x", () => {
  it("fits a count near the smallest double beside counts of 1, its slope ln(count)/s and its error 1/(s·√count)", () => {
    ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'].forEach((formula) =>
      TINY_COUNT_UNITS.forEach((scale) => {
        const [slope = Number.NaN, error = Number.NaN] = x1Of(`=${formula}`, [
          [TINY_COUNT, scale],
          [1, 0],
          [1, 0],
        ]);
        assert.ok(isNear(slope * scale, Math.log(TINY_COUNT)), `${formula} at ${scale}: ${slope}`);
        assert.ok(isNear(error * scale * Math.sqrt(TINY_COUNT), 1), `${formula} at ${scale}: ${error}`);
      }),
    );
  });

  it("fits counts below the smallest normal double at one x in any units: slope ln(mean)/s, error 1/(s·√Σy)", () => {
    const counts = [1, 2, 3].map((share) => share * SUBNORMAL_COUNT);
    const mean = counts[1] ?? Number.NaN;
    const total = counts.reduce((sum, count) => sum + count, 0);
    ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'].forEach((formula) =>
      SUBNORMAL_UNITS.forEach((scale) => {
        const [slope = Number.NaN, error = Number.NaN] = x1Of(
          `=${formula}`,
          counts.map((count) => [count, scale]),
        );
        assert.ok(isNear(slope * scale, Math.log(mean)), `${formula} at ${scale}: ${slope}`);
        assert.ok(isNear(error * scale * Math.sqrt(total), 1), `${formula} at ${scale}: ${error}`);
      }),
    );
  });
});

describe("POISSON.REG's closed forms in any units of x", () => {
  it("answers two groups' slope ln(ratio)/(s·share) at any units, small counts or huge", () => {
    [1, HUGE_COUNT].forEach((size) =>
      [1, 3, 10].forEach((scale) => {
        const rows = [1, 1, 2, 2].map((y, at) => [y * size, 1, scale * (at < 2 ? 1 : GROUP_SHARE)]);
        const slope = row(spilledBeside("=POISSON.REG(A1:A4,B1:C4,FALSE)", rows), "x2")[1];
        assert.ok(typeof slope === "number" && isNear(slope * scale, Math.LN2 / (GROUP_SHARE - 1)), `${size} at ${scale}: ${slope}`);
      }),
    );
  });

  it("answers a zero slope with z 0 for equal huge counts at repeated x summing to 0, whatever the units", () =>
    ["POISSON.REG(A1:A5,B1:B5,FALSE)", 'GLM(A1:A5,B1:B5,"poisson","log",FALSE)'].forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => {
        const [slope, , z] = x1Of(
          `=${formula}`,
          BALANCED_X.map((x) => [HUGE_COUNT, scale * x]),
        );
        assert.ok(isNear(Number(slope) * scale, 0) && isNear(Number(z), 0), `${formula} at ${scale}: ${slope} ${z}`);
      }),
    ));

  it("keeps a count far below another at the same x: t = e^slope solves 2t² − count·t − 1 = 0", () =>
    ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'].forEach((formula) => {
      const [slope = Number.NaN] = x1Of(`=${formula}`, [
        [HUGE_COUNT, 1],
        [SMALL_BESIDE, 1],
        [HUGE_COUNT, -1],
      ]);
      assert.ok(isNear(slope, Math.log((SMALL_BESIDE + Math.sqrt(SMALL_BESIDE ** 2 + 8)) / 4)), `${formula}: ${slope}`);
    }));

  it("answers a zero slope with z 0 for equal huge counts, whatever the units", () => {
    [1, 3, 10].forEach((scale) => {
      const rows = [1, 1, NEAR_EQUAL_SHARE, NEAR_EQUAL_SHARE].map((x) => [HUGE_COUNT, 1, scale * x]);
      const [slope, , z] = row(spilledBeside("=POISSON.REG(A1:A4,B1:C4,FALSE)", rows), "x2").slice(1, 4);
      assert.deepEqual([slope, z], [0, 0], `at ${scale}`);
    });
  });

  it("answers equal counts through a constant exactly: deviance, Pearson χ² and pseudo r² 0", () => {
    ["=POISSON.REG(A1:A3,B1:B3)", '=GLM(A1:A3,B1:B3,"poisson","log")'].forEach((formula) => {
      const table = spilledBeside(
        formula,
        [1, 2, 3].map((x) => [HUGE_COUNT, x]),
      );
      ["Deviance", "Pearson chi2", "Pseudo R-squ. (CS)"].forEach((label) =>
        assert.ok(row(table, label)[1] === 0, `${formula} ${label}: ${row(table, label)[1]}`),
      );
    });
  });
});

// A count whose slope is ln of it, in a column apart from one whose count is near the largest double.
const TINY_APART = 1e-45;
const APART_FROM_HUGE = 1e300;
// A count whose mean the shifts toward the smallest double would round, beside one near the largest double.
const NORMAL_APART = 1.5e-16;
const APART_FROM_HUGE_NORMAL = 1e308;

describe("POISSON.REG's moves past the doubles, in any units of x", () => {
  it("moves past a score beyond the doubles: counts near the largest double at x repeated three to two, any units", () =>
    ["POISSON.REG(A1:A5,B1:B5,FALSE)", 'GLM(A1:A5,B1:B5,"poisson","log",FALSE)'].forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => {
        const [slope = Number.NaN, error = Number.NaN] = x1Of(
          `=${formula}`,
          UNEVEN_X.map((x) => [LARGEST_EQUAL_COUNT, scale * x]),
        );
        assert.ok(isNear(slope * scale, Math.log(LARGEST_EQUAL_COUNT / UNEVEN_X.filter((x) => x > 0).length)), `${formula} at ${scale}: ${slope}`);
        assert.ok(isNear(error * scale * Math.sqrt(LARGEST_EQUAL_COUNT), 1), `${formula} at ${scale}: ${error}`);
      }),
    ));

  it("halves a first move past the doubles back inside: counts near the largest double at a small negative x, any units", () =>
    ["POISSON.REG(A1:A4,B1:B4,FALSE)", 'GLM(A1:A4,B1:B4,"poisson","log",FALSE)'].forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => {
        const rows = [[0, scale], ...Array.from({ length: OVERSIZED_ROWS }, () => [OVERSIZED_COUNT, OVERSIZED_X * scale])];
        const [slope = Number.NaN, error = Number.NaN] = x1Of(`=${formula}`, rows);
        assert.ok(isNear(slope * scale * OVERSIZED_X, Math.log(OVERSIZED_COUNT)), `${formula} at ${scale}: ${slope}`);
        const information = OVERSIZED_X * Math.sqrt(OVERSIZED_ROWS) * Math.sqrt(OVERSIZED_COUNT);
        assert.ok(isNear(Math.abs(error * scale * information), 1), `${formula} at ${scale}: ${error}`);
      }),
    ));
});

// A zero count at x = 3s beside a count near the largest double at the smallest double's x: e^(3s·slope) is
// 1e308 · MIN_VALUE / 3, which a column shifted toward 1 by rounding would lose.
const SUBNORMAL_X_COUNT = 1e308;
const SUBNORMAL_X_SHARE = 3;
const SUBNORMAL_X_SCALES = [1, 2, 3, 4];
// The same column with every x a normal double.
const NORMAL_X_FACTOR = 2 ** 54;
// A count of 2 at x = s·2^510, whose square passes the doubles, beside a count at the smallest double's x: e^(x·slope)
// is 2, and the tiny x, below the large one by more than the doubles span, adds nothing.
const HUGE_X = 2 ** 510;
const HUGE_X_COUNT = 2;
const HUGE_X_SCALES = [1, 3, 5];

describe("POISSON.REG's column shifted toward 1 without losing an x", () => {
  const formulas = ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'];

  it("fits a subnormal x beside a normal one at every scale, and the column times 2^54 alike", () =>
    formulas.forEach((formula) =>
      [1, NORMAL_X_FACTOR].forEach((factor) =>
        SUBNORMAL_X_SCALES.forEach((scale) => {
          const unit = scale * factor;
          const rows = [
            [0, SUBNORMAL_X_SHARE * unit],
            [SUBNORMAL_X_COUNT, unit * Number.MIN_VALUE],
            [1, 0],
          ];
          const [slope = Number.NaN, error = Number.NaN] = x1Of(`=${formula}`, rows);
          const share = (SUBNORMAL_X_COUNT * Number.MIN_VALUE) / SUBNORMAL_X_SHARE;
          assert.ok(isNear(slope * unit, Math.log(share) / SUBNORMAL_X_SHARE), `${formula} at ${unit}: ${slope}`);
          assert.ok(isNear(error * unit * SUBNORMAL_X_SHARE * Math.sqrt(share), 1), `${formula} at ${unit}: ${error}`);
        }),
      ),
    ));
});

describe("POISSON.REG's column shifted toward 1 within its products' range", () => {
  it("fits an x whose square passes the doubles beside the smallest double's x, at every scale", () =>
    ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'].forEach((formula) =>
      HUGE_X_SCALES.forEach((scale) => {
        const rows = [
          [HUGE_X_COUNT, scale * HUGE_X],
          [SUBNORMAL_X_SHARE, scale * Number.MIN_VALUE],
          [1, 0],
        ];
        const [slope = Number.NaN, error = Number.NaN] = x1Of(`=${formula}`, rows);
        assert.ok(isNear(slope * scale * HUGE_X, Math.log(HUGE_X_COUNT)), `${formula} at ${scale}: ${slope}`);
        assert.ok(isNear(error * scale * HUGE_X * Math.sqrt(HUGE_X_COUNT), 1), `${formula} at ${scale}: ${error}`);
      }),
    ));
});

// Two zero counts whose means must stay apart in a ratio of 2 beside a count near the largest double: shifted by the
// largest mean, both small means are 0, and a sum that drops them loses the first column's score.
const SMALL_MEANS_COUNT = 1e300;
const SMALL_MEANS_ROWS = [
  [0, 1, -0.1],
  [0, -2, -0.1],
  [SMALL_MEANS_COUNT, 0, 1],
];
const SMALL_MEANS_SLOPE = Math.log(2) / 3;

describe("POISSON.REG's small means beside a huge one", () => {
  it("keeps the means the shift would take to 0 in the score", () =>
    ["POISSON.REG(A1:A3,B1:C3,FALSE)", 'GLM(A1:A3,B1:C3,"poisson","log",FALSE)'].forEach((formula) => {
      const [slope = Number.NaN, error = Number.NaN] = row(spilledBeside(`=${formula}`, SMALL_MEANS_ROWS), "x1")
        .slice(1, 3)
        .map(Number);
      const smallMean = (2 ** (1 / 3) / 2) * SMALL_MEANS_COUNT ** -0.1;
      assert.ok(isNear(slope, SMALL_MEANS_SLOPE), `${formula}: ${slope}`);
      assert.ok(isNear(error * Math.sqrt(6 * smallMean), 1), `${formula}: ${error}`);
    }));
});

// A tiny count at x = 2^120 beside a count near the largest double in another column: shifted by the largest weight,
// the tiny count's weight falls below the normal doubles and loses its digits.
const TINY_WEIGHT_COUNT = 1.5e-16;
const TINY_WEIGHT_X = 2 ** 120;
const TINY_WEIGHT_BESIDE = 1e308;
const TINY_WEIGHT_UNITS = [1, 3, 2 ** 40];

describe("POISSON.REG's tiny weight beside a huge one in another column", () => {
  it("keeps the tiny weight's digits in the first column's error, any units of the second", () =>
    ["POISSON.REG(A1:A3,B1:C3,FALSE)", 'GLM(A1:A3,B1:C3,"poisson","log",FALSE)'].forEach((formula) =>
      TINY_WEIGHT_UNITS.forEach((scale) => {
        const rows = [
          [TINY_WEIGHT_COUNT, TINY_WEIGHT_X, 0],
          [TINY_WEIGHT_BESIDE, 0, scale],
          [1, Number.MIN_VALUE, 0],
        ];
        const [slope = Number.NaN, error = Number.NaN] = row(spilledBeside(`=${formula}`, rows), "x1")
          .slice(1, 3)
          .map(Number);
        assert.ok(isNear(slope * TINY_WEIGHT_X, Math.log(TINY_WEIGHT_COUNT)), `${formula} at ${scale}: ${slope}`);
        assert.ok(isNear(error * TINY_WEIGHT_X * Math.sqrt(TINY_WEIGHT_COUNT), 1), `${formula} at ${scale}: ${error}`);
      }),
    ));
});

// Two zero counts at x1 = ±2^120 whose means stay in a ratio of 2, beside a count near the largest double in x2 that
// pushes their weights below the normal doubles once shifted: the first column's information is theirs alone.
const LOST_X = 2 ** 120;
const LOST_X2 = -0.284;
const LOST_SCALES = [1, 3, 5];

describe("POISSON.REG's information that no common power keeps", () => {
  it("answers the first column's closed-form error, or #NUM!, never an error from weights that lost their digits", () =>
    ["POISSON.REG(A1:A4,B1:C4,FALSE)", 'GLM(A1:A4,B1:C4,"poisson","log",FALSE)'].forEach((formula) =>
      LOST_SCALES.forEach((scale) => {
        const rows = [
          [0, LOST_X, LOST_X2 * scale],
          [0, -2 * LOST_X, LOST_X2 * scale],
          [TINY_WEIGHT_BESIDE, 0, scale],
          [1, Number.MIN_VALUE, 0],
        ];
        const table = spilledBeside(`=${formula}`, rows);
        if (scale === 1 || table[0]?.[0] !== "#NUM!") {
          const error = Number(row(table, "x1")[2]);
          const smallMean = 2 ** (1 / 3) * TINY_WEIGHT_BESIDE ** LOST_X2;
          assert.ok(isNear(error * LOST_X * Math.sqrt(3 * smallMean), 1), `${formula} at ${scale}: ${error}`);
        }
      }),
    ));
});

describe("POISSON.REG's scores apart in size, one per column", () => {
  const formulas = ["POISSON.REG(A1:A3,B1:C3,FALSE)", 'GLM(A1:A3,B1:C3,"poisson","log",FALSE)'];
  const apart = (count: number, scale: number, huge = APART_FROM_HUGE): number[][] => [
    [count, scale, 0],
    [huge, 0, scale],
    [1, 0, 0],
  ];

  it("fits ln of a tiny count in one column beside a count near the largest double in another, any units", () =>
    formulas.forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => {
        const slope = Number(row(spilledBeside(`=${formula}`, apart(TINY_APART, scale)), "x1")[1]);
        assert.ok(isNear(slope * scale, Math.log(TINY_APART)), `${formula} at ${scale}: ${slope}`);
      }),
    ));

  it("answers each column's closed slope and SE where one count's mean is normal and the other's near the largest double", () =>
    formulas.forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => {
        const table = spilledBeside(`=${formula}`, apart(NORMAL_APART, scale, APART_FROM_HUGE_NORMAL));
        [
          ["x1", NORMAL_APART],
          ["x2", APART_FROM_HUGE_NORMAL],
        ].forEach(([label = "", count = Number.NaN]) => {
          const [slope = Number.NaN, error = Number.NaN] = row(table, String(label)).slice(1, 3).map(Number);
          assert.ok(isNear(slope * scale, Math.log(Number(count))), `${formula} ${label} at ${scale}: ${slope}`);
          assert.ok(isNear(error * scale * Math.sqrt(Number(count)), 1), `${formula} ${label} at ${scale}: ${error}`);
        });
      }),
    ));

  it("answers #NUM! where that count is 0, any units", () =>
    formulas.forEach((formula) =>
      BALANCED_UNITS.forEach((scale) => assert.deepEqual(spilledBeside(`=${formula}`, apart(0, scale))[0], ["#NUM!"], `${formula} at ${scale}`)),
    ));
});

describe("GLM's Poisson fit, which POISSON.REG is, near the ends of the doubles", () => {
  const formulas = ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'];

  it("fits a slope whose mean at another row rounds to 0, its summary that of the row at x = 0, whose mean is 1", () =>
    formulas.forEach((formula) => {
      const rows = [
        [0, 2],
        [SMALL_COUNT, 1],
        [SMALL_COUNT, 0],
      ];
      const table = spilledBeside(`=${formula}`, rows);
      const cell = (label: string): number => Number(row(table, label)[1]);
      assert.ok(isNear(cell("x1"), Math.log(SMALL_COUNT)), `${formula}: ${cell("x1")}`);
      // Every other term is below ε: ln L = −μ, deviance 2μ, Pearson μ, and the null fit's ln L rounds to 0.
      const expected: [string, number][] = [
        ["Log-Likelihood", -1],
        ["Deviance", 2],
        ["Pearson chi2", 1],
        ["Pseudo R-squ. (CS)", -Math.expm1(2 / rows.length)],
      ];
      expected.forEach(([label, value]) => assert.ok(isNear(cell(label), value), `${formula} ${label}: ${cell(label)}`));
    }));

  it("is #NUM! where every row x marks has a count of 0, as its mean rounds to 0", () =>
    formulas.forEach((formula) =>
      assert.equal(
        spilledBeside(`=${formula}`, [
          [0, 2],
          [0, 1],
          [1, 0],
        ])[0]?.[0],
        "#NUM!",
        formula,
      ),
    ));

  it("fits counts near the largest double without a constant, equal or not, whose sum passes it", () =>
    formulas.forEach((formula) =>
      [1, UNEQUAL_SHARE].forEach((share) => {
        const [slope = Number.NaN] = x1Of(`=${formula}`, [
          [LARGEST_EQUAL_COUNT, 1],
          [share * LARGEST_EQUAL_COUNT, 0],
          [LARGEST_EQUAL_COUNT, 0],
        ]);
        assert.ok(isNear(slope, Math.log(LARGEST_EQUAL_COUNT)), `${formula} at ${share}: ${slope}`);
      }),
    ));
  it("keeps a small mean's score beside a count near the largest double: #NUM! when separated, ln(count) when not", () =>
    ["POISSON.REG(A1:A15,B1:C15,FALSE)", 'GLM(A1:A15,B1:C15,"poisson","log",FALSE)'].forEach((formula) => {
      assert.equal(spilledBeside(`=${formula}`, besideHuge(0))[0]?.[0], "#NUM!", formula);
      const slope = Number(row(spilledBeside(`=${formula}`, besideHuge(SMALL_SECOND_COUNT)), "x1")[1]);
      assert.ok(isNear(slope * BESIDE_HUGE_X, Math.log(SMALL_SECOND_COUNT)), `${formula}: ${slope}`);
    }));
});

describe("GLM's Poisson summary where a positive count's mean is below the normal doubles", () => {
  const formulas = ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'];
  const summaryOf = (formula: string, rows: number[][]) => {
    const table = spilledBeside(`=${formula}`, rows);
    return (label: string): CellValue => row(table, label)[1];
  };

  it("answers the summary where a positive count's mean rounds to 0, from that row's linear predictor", () =>
    formulas.forEach((formula) => {
      const summary = summaryOf(formula, [
        [SMALL_COUNT, 2],
        [SMALL_COUNT, 1],
        [SMALL_COUNT, 0],
      ]);
      const cell = (label: string): number => Number(summary(label));
      // The score 2(t − z²) + (t − z) = 0 puts z = e^β near 3t, so the first mean z² is below the doubles; that row adds
      // t²/z² = 1/9 to Pearson and the row at x = 0, whose mean is 1, gives the rest.
      assert.ok(isNear(cell("x1"), Math.log(3 * SMALL_COUNT)), `${formula}: ${cell("x1")}`);
      const expected: [string, number][] = [
        ["Log-Likelihood", -1],
        ["Deviance", 2],
        ["Pearson chi2", 1 + 1 / 9],
        ["Pseudo R-squ. (CS)", -Math.expm1(2 / 3)],
      ];
      expected.forEach(([label, value]) => assert.ok(isNear(cell(label), value), `${formula} ${label}: ${cell(label)}`));
    }));

  it("answers 0 deviance, Pearson and pseudo r² for equal counts below the normal doubles, whose fit is the null model", () =>
    formulas.forEach((formula) => {
      const summary = summaryOf(formula, [
        [SUBNORMAL_COUNT, 1],
        [SUBNORMAL_COUNT, 1],
        [SUBNORMAL_COUNT, 1],
      ]);
      ["Deviance", "Pearson chi2", "Pseudo R-squ. (CS)"].forEach((label) => assert.ok(summary(label) === 0, `${formula} ${label}: ${String(summary(label))}`));
    }));

  it("is #NUM! for a Pearson χ² past the largest double, and answers one just below it", () =>
    formulas.forEach((formula) => {
      // x1 settles at −800 here, so the first row's part is y²·e^800: just past the largest double, then just below it.
      const pearsonAt = (count: number): CellValue => summaryOf(formula, [[count, 1], ...PAST_LARGEST_TAIL])("Pearson chi2");
      assert.equal(pearsonAt(PAST_LARGEST_COUNT), "#NUM!", formula);
      const below = Number(pearsonAt(BELOW_LARGEST_COUNT));
      assert.ok(below > Number.MAX_VALUE * (1 - BELOW_LARGEST_SHARE) && below <= Number.MAX_VALUE, `${formula}: ${below}`);
    }));
});

describe("GLM's Poisson Pearson χ², which POISSON.REG's is, near the ends of the doubles", () => {
  const formulas = ["POISSON.REG(A1:A3,B1:B3,FALSE)", 'GLM(A1:A3,B1:B3,"poisson","log",FALSE)'];

  it("answers a Pearson χ² whose squares would pass the doubles", () => {
    const table = spilledBeside(
      `=${formulas[1]}`,
      [1, 2, 3].map((share) => [share * LARGE_COUNT, 1]),
    );
    assert.ok(isNear(Number(row(table, "Pearson chi2")[1]), LARGE_COUNT), JSON.stringify(row(table, "Pearson chi2")));
  });

  it("answers a Pearson χ² whose residual over a mean near the smallest double would pass the doubles", () =>
    formulas.forEach((formula) => {
      const table = spilledBeside(`=${formula}`, TINY_MEAN_TABLE);
      const eta = Number(row(table, "x1")[1]);
      const [[count = Number.NaN]] = TINY_MEAN_TABLE;
      const pearson = Number(row(table, "Pearson chi2")[1]);
      // The other rows' terms are near 1, far below this row's; its mean e^η is subnormal, so y²·e^(−η) is taken whole.
      assert.ok(isNear(pearson, Math.exp(2 * Math.log(count) - eta)), `${formula}: ${pearson}`);
    }));
});

describe(`POISSON.REG over generated tables (POISSON_UNITS_SEED=${SEED})`, () => {
  let state = SEED;
  const random = (): number => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const count = (): number => (random() < ZERO_SHARE ? 0 : Math.floor(random() * LARGEST_COUNT));
  const x = (): number => (random() < ZERO_SHARE ? 0 : Math.round((random() * 4 - 1) * 100) / 100);

  it("answers each table in any units of x, and as GLM's Poisson fit does", () => {
    Array.from({ length: GENERATED_TABLES }, (_, table) => {
      const size = 3 + Math.floor(random() * 6);
      const width = 1 + Math.floor(random() * 2);
      const rows = Array.from({ length: size }, () => [count(), ...Array.from({ length: width }, x)]);
      const last = width === 1 ? "B" : "C";
      ["FALSE", "TRUE"].forEach((constant) => {
        const formula = `=POISSON.REG(A1:A${size},B1:${last}${size},${constant})`;
        const own = spilledBeside(formula, rows);
        const volume = designVolume(rows, constant === "TRUE");
        const conditioned = (volume === 0 || volume >= MIN_DESIGN_VOLUME) && predictorSpan(own, rows) <= MAX_PREDICTOR_SPAN;
        if (conditioned) expectUnitFree(formula, rows, `table ${table} ${constant}`);
        const glm = spilledBeside(`=GLM(A1:A${size},B1:${last}${size},"poisson","log",${constant})`, rows);
        assert.deepEqual(
          own.filter((cells) => /^(x|const)/.test(String(cells[0]))),
          glm.filter((cells) => /^(x|const)/.test(String(cells[0]))),
          `table ${table} ${constant}`,
        );
      });
    });
  });
});
