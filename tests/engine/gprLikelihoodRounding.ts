// A first-order bound on how far rounding the correlations moves a GPR fit's log marginal likelihood: the part of
// its rounding that grows with the hyperparameters, as the rational quadratic's does with α.

import { correlations, squaredDistance, type KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import type { GpFit } from "../../src/engine/functions/gp-regression-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { choleskySolved } from "../../src/engine/functions/triangular-solve-math.ts";

// Roundings in a correlation's own arithmetic (a sum, a quotient, a product, the power or exponential), at most.
const FORMULA_ROUNDINGS = 4;
const HALF = 0.5;
// Matérn's largest factor on the scaled distance, ν 2.5's √5 (ν 1.5's is √3, ν 0.5's 1).
const MATERN_LARGEST_FACTOR = Math.sqrt(5);

/** How many ε of relative error one correlation can carry: its formula's roundings and the one it amplifies. */
function correlationShare(settings: KernelSettings, squared: number): number {
  const scaledSquared = squared / settings.lengthScale ** 2;
  // (1 + d²/2αl²)^−α raises its base's rounding to the power α.
  if (settings.kind === "rational_quadratic") return settings.shape + FORMULA_ROUNDINGS;
  // exp(−r²/2) and exp(−√5·r) turn their argument's relative rounding into one of the result.
  if (settings.kind === "rbf") return HALF * scaledSquared + FORMULA_ROUNDINGS;
  return MATERN_LARGEST_FACTOR * Math.sqrt(scaledSquared) + FORMULA_ROUNDINGS;
}

const inverseOf = (fit: GpFit): Matrix =>
  fit.points.map((_row, column) =>
    choleskySolved(
      fit.lower,
      fit.points.map((_other, row) => (row === column ? 1 : 0)),
    ),
  );

/** ½ Σ |ααᵀ − K⁻¹|ᵢⱼ · |δKᵢⱼ| over the covariance's rounding δK, the diagonal's correlation being exactly 1. */
export function likelihoodRounding(fit: GpFit): number {
  const inverse = inverseOf(fit);
  const correlated = correlations(fit.settings, fit.points, fit.points);
  const terms = fit.points.flatMap((left, i) =>
    fit.points.map((right, j) => {
      if (i === j) return 0;
      const weight = Math.abs((fit.weights[i] ?? 0) * (fit.weights[j] ?? 0) - (inverse[i]?.[j] ?? 0));
      return weight * fit.settings.amplitude * (correlated[i]?.[j] ?? 0) * correlationShare(fit.settings, squaredDistance(left, right));
    }),
  );
  return HALF * Number.EPSILON * terms.reduce((sum, term) => sum + term, 0);
}
