// The log marginal likelihood's analytic gradient over the log hyperparameters: equal to scikit-learn 1.10.0's at a
// measured point, and to a central difference of the likelihood on generated kernels of every kind.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { covarianceGradients } from "../../src/engine/functions/gp-kernel-gradient-math.ts";
import { asScikitLearnKeepsThem, correlations, type Adjustable, type KernelKind, type KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import { gpFit, likelihoodGradient } from "../../src/engine/functions/gp-regression-math.ts";
import { squaredDistance } from "../../src/engine/functions/linear-algebra-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const REFERENCE_TOLERANCE = 1e-12;
// A central difference with step h is off by about h² times the third derivative, plus rounding over h.
const DIFFERENCE_STEP = 1e-5;
const DIFFERENCE_TOLERANCE = 1e-5;

function gradientAt(settings: KernelSettings, points: number[][], values: number[], free: readonly Adjustable[]): number[] {
  const fit = gpFit(settings, points, values);
  assert.ok(!isSpreadsheetErrorValue(fit));
  return likelihoodGradient(fit, covarianceGradients(settings, points, free));
}

const likelihoodAt = (settings: KernelSettings, points: number[][], values: number[]): number => {
  const fit = gpFit(settings, points, values);
  assert.ok(!isSpreadsheetErrorValue(fit));
  return fit.logMarginalLikelihood;
};

// scikit-learn 1.10.0 (measured): log_marginal_likelihood(theta, eval_gradient=True) for
// ConstantKernel(1.3) * RationalQuadratic(0.7, 1.7) + WhiteKernel(0.2), theta order amplitude, α, length scale, noise.
const POINTS = [
  [-1.2, 0.4],
  [0.3, 2.1],
  [1.7, -0.8],
  [2.5, 1.1],
  [-2.2, -1.9],
];
const VALUES = [0.11, 1.42, 0.31, 1.27, -1.62];
const SCIKIT_LEARN_GRADIENT = [-0.7353686121130001, -0.024638071999386467, 0.10956410624464802, -0.12003645248469608];

describe("the likelihood gradient against scikit-learn", () => {
  it("matches log_marginal_likelihood(eval_gradient=True) for every adjustable hyperparameter", () => {
    const settings = asScikitLearnKeepsThem({ kind: "rational_quadratic", amplitude: 1.3, shape: 1.7, lengthScale: 0.7, noise: 0.2 });
    const free: Adjustable[] = ["amplitude", "shape", "lengthScale", "noise"];
    const gradient = gradientAt(settings, POINTS, VALUES, free);
    SCIKIT_LEARN_GRADIENT.forEach((value, i) =>
      assert.ok(Math.abs((gradient[i] ?? 0) - value) <= REFERENCE_TOLERANCE * Math.abs(value), `${free[i]}: ${gradient[i]} vs ${value}`),
    );
  });
});

const FAR_POINTS = [[0], [1e200]];
const FAR_KERNELS: KernelSettings[] = [
  { kind: "rbf", amplitude: 1, shape: 1, lengthScale: 1, noise: 0.5 },
  { kind: "matern", amplitude: 1, shape: 0.5, lengthScale: 1, noise: 0.5 },
  { kind: "rational_quadratic", amplitude: 1, shape: 1, lengthScale: 1, noise: 0.5 },
];

// A length scale whose square times 2·base passes the largest double, while r = d / (2αl²) is 1/2: k = 2/3.
const HUGE_SCALE = 8e153;
const HALF_RATIO = 0.5;
const HUGE_CORRELATION = (1 + HALF_RATIO) ** -1;
const HUGE_TERMS = [HUGE_CORRELATION * 2 * (HALF_RATIO / (1 + HALF_RATIO)), HUGE_CORRELATION * (HALF_RATIO / (1 + HALF_RATIO) - Math.log(1 + HALF_RATIO))];

describe("the rational quadratic's gradient at a length scale near the largest double", () => {
  it("is the analytic derivative, with no intermediate product overflowing", () => {
    const settings: KernelSettings = { kind: "rational_quadratic", amplitude: 1, shape: 1, lengthScale: HUGE_SCALE, noise: 0.1 };
    const free: Adjustable[] = ["lengthScale", "shape"];
    covarianceGradients(settings, [[0], [HUGE_SCALE]], free).forEach((gradient, g) => {
      const expected = HUGE_TERMS[g] ?? 0;
      assert.ok(Math.abs((gradient[0]?.[1] ?? 0) - expected) <= REFERENCE_TOLERANCE * Math.abs(expected), `${free[g]}: ${gradient[0]?.[1]} vs ${expected}`);
    });
  });
});

// 2⁻⁵³⁷: its square is the smallest subnormal, so d and l² both round to it.
const SUBNORMAL_ROOT = 2 ** -537;
const PINNED_RATIONAL = [
  { label: "2 · base overflows though base does not", lengthScale: 1e-4, shape: 0.5, far: 1e150 },
  { label: "q overflows and α · r would", lengthScale: 1e-4, shape: 1.01, far: 1.9e150 },
  { label: "d and l² subnormal", lengthScale: SUBNORMAL_ROOT, shape: 2, far: SUBNORMAL_ROOT },
];

describe("the covariance's gradient where the correlation vanishes", () => {
  it("is zero between repeated points at an α whose double overflows", () => {
    const settings: KernelSettings = { kind: "rational_quadratic", amplitude: 1, shape: 1e308, lengthScale: 1, noise: 0.1 };
    const free: Adjustable[] = ["lengthScale", "shape"];
    covarianceGradients(settings, [[0], [0]], free).forEach((gradient, g) =>
      assert.deepEqual(
        gradient,
        [
          [0, 0],
          [0, 0],
        ],
        `${free[g]}`,
      ),
    );
  });

  it("is scikit-learn's own terms at the edges of the doubles, its rounding kept", () => {
    PINNED_RATIONAL.forEach(({ label, lengthScale, shape, far }) => {
      const settings: KernelSettings = { kind: "rational_quadratic", amplitude: 1, shape, lengthScale, noise: 1 };
      const points = [[0], [far]];
      const [lengthTerm, shapeTerm] = covarianceGradients(settings, points, ["lengthScale", "shape"]);
      const k = correlations(settings, points, points)[0]?.[1] ?? 0;
      const expected = scikitLearnTerms(squaredDistance([0], [far]), k, settings);
      const actual = [lengthTerm?.[0]?.[1] ?? Number.NaN, shapeTerm?.[0]?.[1] ?? Number.NaN];
      assert.ok(expected !== null, label);
      assert.ok(agrees(actual[0] ?? 0, expected.length, Math.abs(expected.length)), `${label} length: ${actual[0]} vs ${expected.length}`);
      assert.ok(agrees(actual[1] ?? 0, expected.shape, expected.shapeScale), `${label} α: ${actual[1]} vs ${expected.shape}`);
    });
  });

  it("is scikit-learn's between distinct points at an α whose double overflows", () => {
    const settings: KernelSettings = { kind: "rational_quadratic", amplitude: 1, shape: 1e308, lengthScale: 1, noise: 1 };
    const [lengthTerm] = covarianceGradients(settings, [[0], [1]], ["lengthScale"]);
    assert.equal(lengthTerm?.[0]?.[1], 1);
  });

  it("is zero between points whose distance overflows, never NaN", () => {
    FAR_KERNELS.forEach((settings) => {
      const free: Adjustable[] = settings.kind === "rational_quadratic" ? ["lengthScale", "shape"] : ["lengthScale"];
      covarianceGradients(settings, FAR_POINTS, free).forEach((gradient, g) =>
        assert.deepEqual([gradient[0]?.[1], gradient[1]?.[0]], [0, 0], `${settings.kind} ${free[g]}`),
      );
    });
  });
});

const baseSeed = Number(process.env["GP_GRADIENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const MIN_ROWS = 3;
const EXTRA_ROWS = 8;
const POINT_RANGE = 6;
const HALF = 0.5;
const SETTING_LOW = 0.3;
const SETTING_RANGE = 2;
const KINDS: KernelKind[] = ["rbf", "matern", "rational_quadratic"];
const SMOOTHNESSES = [0.5, 1.5, 2.5];

const drawn = (random: Random): number => SETTING_LOW + random() * SETTING_RANGE;

function drawnSettings(random: Random): { settings: KernelSettings; free: Adjustable[] } {
  const kind = pick(random, KINDS);
  const shape = kind === "matern" ? pick(random, SMOOTHNESSES) : drawn(random);
  const settings: KernelSettings = { kind, amplitude: drawn(random), lengthScale: drawn(random), shape, noise: drawn(random) };
  const free: Adjustable[] = kind === "rational_quadratic" ? ["amplitude", "shape", "lengthScale", "noise"] : ["amplitude", "lengthScale", "noise"];
  return { settings, free };
}

describe(`generated kernels (seed ${baseSeed}; rerun with GP_GRADIENT_SEED=${baseSeed})`, () => {
  it("equals a central difference of the likelihood along each log hyperparameter", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const rows = MIN_ROWS + Math.floor(random() * EXTRA_ROWS);
      const points = Array.from({ length: rows }, () => [(random() - HALF) * POINT_RANGE, (random() - HALF) * POINT_RANGE]);
      const values = points.map(([a = 0, b = 0]) => Math.sin(a) + Math.cos(b) + (random() - HALF));
      const { settings, free } = drawnSettings(random);
      const gradient = gradientAt(settings, points, values, free);
      free.forEach((name, i) => {
        const at = (step: number): number => likelihoodAt({ ...settings, [name]: settings[name] * Math.exp(step) }, points, values);
        const difference = (at(DIFFERENCE_STEP) - at(-DIFFERENCE_STEP)) / (2 * DIFFERENCE_STEP);
        const slope = gradient[i] ?? Number.NaN;
        assert.ok(
          Math.abs(slope - difference) <= DIFFERENCE_TOLERANCE * Math.max(Math.abs(difference), 1),
          `seed ${baseSeed} ${settings.kind} ${name}: ${slope} vs ${difference}`,
        );
      });
    });
  });
});

const EXTREME_TRIALS = 500;
const EXTREME_ROWS = 4;
const LARGEST_EXPONENT = 308;
const COORDINATES = [0, 1, -1, SUBNORMAL_ROOT, 1e-200, 1e150, 1.9e150, 8e153, 1e200, 1e300];

interface ScikitLearnTerms {
  length: number;
  shape: number;
  /** k · (|α · log(base)| + |d / (2 l² · base)|): the α term's two summands cancel, so its rounding is relative to them. */
  shapeScale: number;
}

/** scikit-learn's rational quadratic terms for one pair, as it writes them; null where an intermediate is not finite
 *  or is 0, so the comparison is made only where its own arithmetic stands. */
function scikitLearnTerms(d: number, k: number, { lengthScale, shape }: KernelSettings): ScikitLearnTerms | null {
  const squared = lengthScale ** 2;
  const base = 1 + d / (2 * shape * squared);
  const parts = [squared, base, squared * base, 2 * squared * base];
  if (!parts.every((part) => Number.isFinite(part) && part > 0)) return null;
  const [logged, fraction] = [shape * Math.log(base), d / (2 * squared * base)];
  const terms = { length: (d * k) / (squared * base), shape: k * (fraction - logged), shapeScale: k * (Math.abs(logged) + Math.abs(fraction)) };
  return Object.values(terms).every(Number.isFinite) ? terms : null;
}

const agrees = (actual: number, expected: number, scale: number): boolean => Math.abs(actual - expected) <= REFERENCE_TOLERANCE * scale;

/** 10 to a power drawn evenly in ±LARGEST_EXPONENT: a hyperparameter anywhere a double reaches. */
const extreme = (random: Random): number => 10 ** ((random() * 2 - 1) * LARGEST_EXPONENT);

describe(`generated extreme kernels (seed ${baseSeed}; rerun with GP_GRADIENT_SEED=${baseSeed})`, () => {
  it("has a finite gradient wherever the kernel's correlations are finite, repeated and far-apart points included", () => {
    forTrials(baseSeed, EXTREME_TRIALS, (random) => {
      const points = Array.from({ length: EXTREME_ROWS }, () => [pick(random, COORDINATES)]);
      const kind = pick(random, KINDS);
      const shape = kind === "matern" ? pick(random, SMOOTHNESSES) : extreme(random);
      const settings: KernelSettings = { kind, amplitude: 1, lengthScale: extreme(random), shape, noise: 1 };
      if (!correlations(settings, points, points).every((row) => row.every(Number.isFinite))) return;
      const free: Adjustable[] = kind === "rational_quadratic" ? ["lengthScale", "shape"] : ["lengthScale"];
      covarianceGradients(settings, points, free).forEach((gradient, g) =>
        assert.ok(
          gradient.every((row) => row.every(Number.isFinite)),
          `seed ${baseSeed} ${kind} ${free[g]} ${JSON.stringify({ settings, points })}`,
        ),
      );
    });
  });

  it("equals scikit-learn's rational quadratic terms wherever its own arithmetic stays finite", () => {
    forTrials(baseSeed, EXTREME_TRIALS, (random) => {
      const points = Array.from({ length: EXTREME_ROWS }, () => [pick(random, COORDINATES)]);
      const settings: KernelSettings = { kind: "rational_quadratic", amplitude: 1, lengthScale: extreme(random), shape: extreme(random), noise: 1 };
      const k = correlations(settings, points, points);
      const [lengthTerms, shapeTerms] = covarianceGradients(settings, points, ["lengthScale", "shape"]);
      points.forEach((left, i) =>
        points.forEach((right, j) => {
          const expected = i === j ? null : scikitLearnTerms(squaredDistance(left, right), k[i]?.[j] ?? 0, settings);
          if (expected === null) return;
          const actual = [lengthTerms?.[i]?.[j] ?? Number.NaN, shapeTerms?.[i]?.[j] ?? Number.NaN];
          const lengthAgrees = agrees(actual[0] ?? 0, expected.length, Math.abs(expected.length));
          assert.ok(
            lengthAgrees && agrees(actual[1] ?? 0, expected.shape, expected.shapeScale),
            `seed ${baseSeed} ${JSON.stringify({ settings, i, j, points, actual, expected })}`,
          );
        }),
      );
    });
  });
});
