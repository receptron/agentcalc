/**
 * BFGS's update of the inverse Hessian as L-BFGS-B makes it, computed on s, y and g each shifted by the power of two
 * that brings its largest entry into [1, 2): exact shifts, so the result is the same double as the plain formulas
 * wherever they stay finite, and no dot product, square or ratio overflows or underflows where the result is a
 * double. Pure.
 */

import { dot } from "./linear-algebra-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

/** The inverse Hessian, and whether an update has been made to it since it was last the identity. */
export interface InverseHessian {
  inverse: number[][];
  learned: boolean;
}

interface Shifted {
  unit: number[];
  exponent: number;
}

const shifted = (v: readonly number[]): Shifted => {
  const exponent = scaleExponent(v);
  return { unit: v.map((value) => timesPowerOfTwo(value, -exponent)), exponent };
};

/** L-BFGS-B's skip test s·y > ε·|g·s|, divided through by |s| |g| so neither side overflows; a curvature that is
 *  no finite number, from a step or gradient change that is not, is skipped too. */
function hasCurvature(s: Shifted, y: Shifted, gradientBefore: readonly number[]): boolean {
  const curvature = dot(s.unit, y.unit);
  if (!(curvature > 0 && Number.isFinite(curvature))) return false;
  const g = shifted(gradientBefore);
  const slope = Math.abs(dot(g.unit, s.unit));
  return slope === 0 || curvature / slope > timesPowerOfTwo(Number.EPSILON, g.exponent - y.exponent);
}

/** (I − ρ y sᵀ)ᵀ H (I − ρ y sᵀ) + ρ s sᵀ with ρ = 1 / s·y, in the shifted terms, each factor in the order that keeps
 *  it the exact shift of (yᵢ / s·y)·sⱼ and (sᵢ / s·y)·sⱼ. */
function productForm(inverse: number[][], s: Shifted, y: Shifted, curvature: number): number[][] {
  const v = s.unit.map((_value, i) => s.unit.map((sj, j) => (i === j ? 1 : 0) - ((y.unit[i] ?? 0) / curvature) * sj));
  const hv = inverse.map((row) => s.unit.map((_value, j) => row.reduce((sum, value, k) => sum + value * (v[k]?.[j] ?? 0), 0)));
  return s.unit.map((si, i) =>
    s.unit.map(
      (sj, j) => hv.reduce((sum, row, k) => sum + (v[k]?.[i] ?? 0) * (row[j] ?? 0), 0) + timesPowerOfTwo((si / curvature) * sj, s.exponent - y.exponent),
    ),
  );
}

/** The BFGS update of the inverse Hessian from step s and gradient change y, the first one made from (s·y / y·y)·I
 *  as L-BFGS-B scales its first matrix; skipped, matrix and all, unless s·y > ε·|g·s|, L-BFGS-B's own skip. */
export function bfgsUpdated(state: InverseHessian, s: readonly number[], y: readonly number[], gradientBefore: readonly number[]): InverseHessian {
  const [step, change] = [shifted(s), shifted(y)];
  if (!hasCurvature(step, change, gradientBefore)) return { inverse: state.inverse, learned: state.learned };
  const curvature = dot(step.unit, change.unit);
  const scale = timesPowerOfTwo(curvature / dot(change.unit, change.unit), step.exponent - change.exponent);
  const inverse = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  return { inverse: productForm(inverse, step, change, curvature), learned: true };
}
