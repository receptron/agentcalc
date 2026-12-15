// MIXEDLM and MIXEDLM.RANDOM, which Excel and Google Sheets do not have, against statsmodels' MixedLM
// (fixtures/mixedlm-reference.json, from tests/tools/generate_mixedlm_reference.py). statsmodels stops at its
// optimiser's gradient tolerance, where the (restricted) log-likelihood is flat: the engine must reach at
// least the log-likelihood at statsmodels' Ψ (computed from each group's V, as the engine does) and come
// within OPTIMUM_GAP of it, and the parameters agree to PARAMETER_TOLERANCE. Then the argument rules both
// ways, the pure pieces, and generated properties, which print their seed; rerun them with MIXEDLM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject, isRows } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { fitMixed } from "../../src/engine/functions/mixedlm-fit-math.ts";
import { logDeterminant, profileAt, type MixedDesign } from "../../src/engine/functions/mixedlm-likelihood-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// statsmodels' optimum is good to its gradient tolerance: its parameters to about this share.
const PARAMETER_TOLERANCE = 2e-4;
// The engine's log-likelihood may pass statsmodels' by at most this much (statsmodels stops short of the top).
const OPTIMUM_GAP = 1e-6;
// The engine's log-likelihood may fall below statsmodels' by at most rounding.
const ROUNDING = 1e-9;
// A variance statsmodels leaves near 0 on the boundary.
const BOUNDARY = 1e-5;
const HEADER = ["", "Coef.", "Std.Err.", "z", "P>|z|", "[0.025", "0.975]"];

interface MixedCase {
  rows: (number | string)[][];
  variables: number;
  slopes: number;
  reml: boolean;
  boundary: boolean;
  fe_params: number[];
  bse_fe: number[];
  cov_re: number[];
  cov_re_se: number[];
  scale: number;
  llf: number;
  llf_direct: number;
  groups: (number | string)[];
  random_effects: number[][];
}

const NUMBER_LISTS = ["fe_params", "bse_fe", "cov_re", "cov_re_se"];
const isCase = (value: unknown): value is MixedCase =>
  isObject(value) &&
  isRows(Reflect.get(value, "rows")) &&
  NUMBER_LISTS.every((key) => {
    const list: unknown = Reflect.get(value, key);
    return Array.isArray(list) && list.every(Number.isFinite);
  }) &&
  Array.isArray(Reflect.get(value, "random_effects")) &&
  Number.isFinite(Reflect.get(value, "llf_direct"));

const cases = referenceCases("mixedlm-reference.json", isCase);

const COLUMNS = "ABCDEFGH";
const columnLetter = (index: number): string => COLUMNS.charAt(index);

/** MIXEDLM or MIXEDLM.RANDOM over y in A, the group in B and the x columns from C. */
function formulaOf(name: string, reference: MixedCase, height = reference.rows.length, tail = ""): string {
  const xs = `C1:${columnLetter(1 + reference.variables)}${height}`;
  const zs = reference.slopes > 0 ? `C1:${columnLetter(1 + reference.slopes)}${height}` : "";
  return `=${name}(A1:A${height}, ${xs}, B1:B${height}, ${zs}, ${reference.reml ? "TRUE" : "FALSE"}${tail})`;
}

/** The number at a cell of a spilled table; fails the test when it is anything else. */
function numberAt(table: CellValue[][], row: number, col: number): number {
  const cell = table[row]?.[col];
  if (typeof cell !== "number") assert.fail(`cell ${row},${col} is ${String(cell)}`);
  return cell;
}

const near = (actual: number, expected: number, tolerance: number, label: string): void => assertRelativelyClose(actual, expected, label, tolerance);

const covarianceNames = (slopes: number): string[] => {
  const names = ["Group", ...Array.from({ length: slopes }, (_, k) => `z${k + 1}`)];
  return names.flatMap((name, i) => names.slice(0, i + 1).map((other, j) => (i === j ? `${name} Var` : `${other} x ${name} Cov`)));
};

describe("MIXEDLM against statsmodels' MixedLM", () => {
  cases.forEach((reference, index) => {
    const label = `case ${index}: ${reference.slopes} slope(s), ${reference.reml ? "REML" : "ML"}${reference.boundary ? ", boundary" : ""}`;
    it(label, () => {
      const table = spilledBeside(formulaOf("MIXEDLM", reference), reference.rows);
      const k = reference.fe_params.length;
      assert.deepEqual(table[0], HEADER);
      assert.deepEqual(
        table.slice(1, k + 1).map((row) => row[0]),
        ["const", ...Array.from({ length: k - 1 }, (_, j) => `x${j + 1}`)],
      );
      reference.fe_params.forEach((value, j) => near(numberAt(table, 1 + j, 1), value, PARAMETER_TOLERANCE, `coef ${j}`));
      reference.bse_fe.forEach((value, j) => near(numberAt(table, 1 + j, 2), value, PARAMETER_TOLERANCE, `bse ${j}`));
      assert.deepEqual(
        table.slice(k + 1, k + 1 + reference.cov_re.length).map((row) => row[0]),
        covarianceNames(reference.slopes),
      );
      reference.cov_re.forEach((value, a) => {
        const actual = numberAt(table, k + 1 + a, 1);
        if (reference.boundary) assert.ok(actual >= 0 && actual <= BOUNDARY, `boundary variance ${actual}`);
        else near(actual, value, PARAMETER_TOLERANCE, `cov_re ${a}`);
      });
      reference.cov_re_se.forEach((value, a) => near(numberAt(table, k + 1 + a, 2), value, PARAMETER_TOLERANCE, `cov_re se ${a}`));
      const summary = k + 1 + reference.cov_re.length;
      assert.deepEqual(
        table.slice(summary).map((row) => row[0]),
        ["Scale", "Log-Likelihood", "No. Observations", "No. Groups"],
      );
      near(numberAt(table, summary, 1), reference.scale, PARAMETER_TOLERANCE, "scale");
      const llf = numberAt(table, summary + 1, 1);
      assert.ok(llf >= reference.llf_direct - ROUNDING * Math.abs(reference.llf_direct), `llf ${llf} below ${reference.llf_direct}`);
      assert.ok(llf - reference.llf <= OPTIMUM_GAP, `llf ${llf} far above statsmodels' ${reference.llf}`);
      assert.deepEqual([numberAt(table, summary + 2, 1), numberAt(table, summary + 3, 1)], [reference.rows.length, reference.groups.length]);
    });
  });
});

describe("MIXEDLM.RANDOM against statsmodels' random_effects", () => {
  cases.forEach((reference, index) => {
    it(`case ${index}: ${reference.groups.length} groups`, () => {
      const table = spilledBeside(formulaOf("MIXEDLM.RANDOM", reference), reference.rows);
      assert.deepEqual(table[0], ["", "Group", ...Array.from({ length: reference.slopes }, (_, k) => `z${k + 1}`)]);
      assert.deepEqual(
        table.slice(1).map((row) => row[0]),
        reference.groups,
      );
      reference.random_effects.forEach((effects, g) =>
        effects.forEach((value, k) => {
          const actual = numberAt(table, 1 + g, 1 + k);
          if (reference.boundary) assert.ok(Math.abs(actual) <= BOUNDARY, `boundary effect ${actual}`);
          else near(actual, value, PARAMETER_TOLERANCE, `group ${g} effect ${k}`);
        }),
      );
    });
  });
});

/** Rows of y, group and one x: three groups of four with a group effect. */
const SMALL: StoredCellValue[][] = [
  [3.1, "a", 0.5],
  [4.0, "a", 1.2],
  [2.2, "a", -0.3],
  [3.5, "a", 0.9],
  [6.1, "b", 0.1],
  [7.2, "b", 1.5],
  [5.4, "b", -0.8],
  [6.6, "b", 0.4],
  [1.0, "c", 0.0],
  [2.4, "c", 1.1],
  [0.3, "c", -1.2],
  [1.9, "c", 0.6],
];
const SMALL_FORMULA = "=MIXEDLM(A1:A12, C1:C12, B1:B12)";

/** MIXEDLM over SMALL with y times factor. */
const sized = (factor: number): CellValue[][] =>
  spilledBeside(
    SMALL_FORMULA,
    SMALL.map(([y, g, x]) => [typeof y === "number" ? y * factor : 0, g ?? "", x ?? 0]),
  );

describe("MIXEDLM's argument rules", () => {
  const base = spilledBeside(SMALL_FORMULA, SMALL);

  it("has_header names the x and random_x columns and REML is the default", () => {
    const rows = [["y", "g", "dose"], ...SMALL];
    const table = spilledBeside("=MIXEDLM(A1:A13, C1:C13, B1:B13, C1:C13, TRUE, TRUE)", rows);
    assert.deepEqual(
      table.map((row) => row[0]),
      ["", "const", "dose", "Group Var", "Group x dose Cov", "dose Var", "Scale", "Log-Likelihood", "No. Observations", "No. Groups"],
    );
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A12, C1:C12, B1:B12, , TRUE)", SMALL), base);
  });

  it("answers the same whatever the row order, and leaves rows with a blank out", () => {
    const reversed = spilledBeside(SMALL_FORMULA, SMALL.toReversed());
    base.forEach((row, r) => row.forEach((cell, c) => (typeof cell === "number" ? near(numberAt(reversed, r, c), cell, 1e-7, `${r},${c}`) : undefined)));
    const withBlank = spilledBeside("=MIXEDLM(A1:A13, C1:C13, B1:B13)", [...SMALL, ["", "c", 2]]);
    base.forEach((row, r) => row.forEach((cell, c) => (typeof cell === "number" ? near(numberAt(withBlank, r, c), cell, 1e-7, `${r},${c}`) : undefined)));
  });

  it("is #DIV/0! for a single group, #N/A for lengths that differ, #VALUE! for text among the numbers or a y of two columns", () => {
    assert.deepEqual(
      spilledBeside(
        SMALL_FORMULA,
        SMALL.map((row) => [row[0] ?? 0, "a", row[2] ?? 0]),
      ),
      [[DIV_ZERO_ERROR.code]],
    );
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A12, C1:C11, B1:B12)", SMALL), [[NA_ERROR.code]]);
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A12, C1:C12, B1:B12, C1:C10)", SMALL), [[NA_ERROR.code]]);
    assert.deepEqual(
      spilledBeside(
        SMALL_FORMULA,
        SMALL.map((row, i) => (i === 3 ? [row[0] ?? 0, "a", "x"] : row)),
      ),
      [[VALUE_ERROR.code]],
    );
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:B12, C1:C12, B1:B12)", SMALL), [[VALUE_ERROR.code]]);
    assert.deepEqual(spilledBeside('=MIXEDLM(A1:A12, C1:C12, B1:B12, , "x")', SMALL), [[VALUE_ERROR.code]]);
  });

  it("answers the first error in argument order, header rows included, before a bad reml or has_header", () => {
    assert.deepEqual(
      spilledBeside(
        '=MIXEDLM(A1:A12, C1:C12, B1:B12, , "x")',
        SMALL.map((row, i) => (i === 0 ? ["=NA()", "a", row[2] ?? 0] : row)),
      ),
      [[NA_ERROR.code]],
    );
    const rows = [["y", "=1/0", "dose"], ...SMALL];
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A13, C1:C13, B1:B13, , TRUE, TRUE)", rows), [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A13, C1:C13, B1:B13, , TRUE, NA())", rows), [[DIV_ZERO_ERROR.code]]);
    assert.deepEqual(spilledBeside("=MIXEDLM(A1:A12, C1:C11, B1:B12, , TRUE, 1/0)", SMALL), [[DIV_ZERO_ERROR.code]]);
  });

  it("fits y of any size: y times 1e150 or 1e-150 scales the table as it should, and a variance past the largest number is #NUM!", () => {
    [1e150, 1e-150].forEach((factor) => {
      const table = sized(factor);
      [1, 2].forEach((row) => [1, 2].forEach((col) => near(numberAt(table, row, col) / factor, numberAt(base, row, col), 1e-6, `β ${row},${col}`)));
      near(numberAt(table, 3, 1) / factor / factor, numberAt(base, 3, 1), 1e-6, "group variance");
      near(numberAt(table, 4, 1) / factor / factor, numberAt(base, 4, 1), 1e-6, "scale");
      near(numberAt(table, 5, 1) + (SMALL.length - 2) * Math.log(factor), numberAt(base, 5, 1), 1e-9, "log-likelihood");
    });
    const huge = sized(1e200);
    near(numberAt(huge, 1, 2) / 1e200, numberAt(base, 1, 2), 1e-6, "β's standard error");
    assert.deepEqual([huge[3]?.[1], huge[4]?.[1]], [NUM_ERROR.code, NUM_ERROR.code]);
  });

  it("passes the first error cell through", () => {
    assert.deepEqual(
      spilledBeside(
        SMALL_FORMULA,
        SMALL.map((row, i) => (i === 5 ? ["=NA()", "b", row[2] ?? 0] : row)),
      ),
      [[NA_ERROR.code]],
    );
  });
});

describe("the pure pieces", () => {
  it("logDeterminant is log |M| of a positive definite M, null otherwise", () => {
    near(
      logDeterminant([
        [4, 2],
        [2, 3],
      ]) ?? Number.NaN,
      Math.log(8),
      1e-14,
      "log det",
    );
    assert.equal(
      logDeterminant([
        [1, 2],
        [2, 1],
      ]),
      null,
    );
  });

  it("fitMixed is #DIV/0! for a single group", () => {
    const design: MixedDesign = { ys: [1, 2, 3], xs: [[1], [1], [1]], zs: [[1], [1], [1]], groups: [[0, 1, 2]], reml: true };
    assert.equal(fitMixed(design), DIV_ZERO_ERROR);
  });

  it("profileAt is null where XᵀV⁻¹X is singular", () => {
    const design: MixedDesign = {
      ys: [1, 2, 3, 4],
      xs: [
        [1, 2],
        [1, 2],
        [1, 2],
        [1, 2],
      ],
      zs: [[1], [1], [1], [1]],
      groups: [
        [0, 1],
        [2, 3],
      ],
      reml: true,
    };
    assert.equal(profileAt(design, [[1]]), null);
  });
});

const SEED = Number(process.env["MIXEDLM_SEED"] ?? "20261215");
const TRIALS = 12;
// y is drawn at a size from 10^-3 to 10^3, so fitMixed's division by max|y| goes both ways.
const SIZE_DECADES = 3;
const gauss = (random: Random): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** A random-intercept design: groups of a few rows, one x, a group effect, y at a random size. */
function randomDesign(random: Random, reml: boolean): MixedDesign {
  const size = 10 ** (SIZE_DECADES * (2 * random() - 1));
  const design = unitDesign(random, reml);
  return { ...design, ys: design.ys.map((y) => y * size) };
}

function unitDesign(random: Random, reml: boolean): MixedDesign {
  const groups = 3 + Math.floor(random() * 5);
  const sizes = Array.from({ length: groups }, () => 2 + Math.floor(random() * 5));
  const effects = sizes.map(() => gauss(random) * (0.2 + random()));
  const rows = sizes.flatMap((size, g) => Array.from({ length: size }, () => ({ g, x: gauss(random) })));
  const ys = rows.map(({ g, x }) => 1 + 0.5 * x + (effects[g] ?? 0) + gauss(random));
  const starts = sizes.map((_, g) => sizes.slice(0, g).reduce((sum, size) => sum + size, 0));
  return {
    ys,
    xs: rows.map(({ x }) => [1, x]),
    zs: rows.map(() => [1]),
    groups: sizes.map((size, g) => Array.from({ length: size }, (_, i) => (starts[g] ?? 0) + i)),
    reml,
  };
}

describe(`generated properties (MIXEDLM_SEED=${SEED})`, () => {
  it("the fit's gradient vanishes inside, and no other variance gives a higher likelihood", () => {
    forTrials(SEED, TRIALS, (random) => {
      const design = randomDesign(random, random() < 0.5);
      const fit = fitMixed(design);
      assert.ok("psi" in fit, `fit (seed ${SEED})`);
      const variance = fit.psi[0]?.[0] ?? 0;
      if (variance > BOUNDARY) near(fit.curvature.gradient[0] ?? 0, 0, 1e-6, `gradient (seed ${SEED})`);
      // fit.profile is the likelihood of y / max|y|, which differs from y's by a constant: compare on y's.
      const best = profileAt(design, fit.psi)?.value ?? Number.NaN;
      [0, 0.5, 0.9, 1.1, 2].forEach((share) => {
        const other = profileAt(design, [[variance * share + (share === 0 ? 0 : 1e-3)]]);
        assert.ok((other?.value ?? Number.NEGATIVE_INFINITY) <= best + ROUNDING * Math.max(1, Math.abs(best)), `share ${share} (seed ${SEED})`);
      });
    });
  });

  it("scaling y scales the fixed effects and the variances, and leaves Ψ alone", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const design = randomDesign(random, true);
      const factor = 1 + random() * 9;
      const [plain, scaled] = [fitMixed(design), fitMixed({ ...design, ys: design.ys.map((y) => y * factor) })];
      assert.ok("psi" in plain && "psi" in scaled, `fits (seed ${SEED})`);
      near(scaled.psi[0]?.[0] ?? 0, plain.psi[0]?.[0] ?? 0, 1e-6, `Ψ (seed ${SEED})`);
      plain.profile.beta.forEach((beta, j) => near((scaled.profile.beta[j] ?? 0) * scaled.unit, beta * plain.unit * factor, 1e-6, `β ${j} (seed ${SEED})`));
    });
  });
});
