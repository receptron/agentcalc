/**
 * BFGS's update of the inverse Hessian as L-BFGS-B makes it: the plain formulas wherever s·y, y·y, g·s and s·y / y·y
 * are finite, so the result is their double; and only where one is not, the same formulas on s, y and g each
 * shifted by the power of two that brings its largest entry into [1, 2), so an overflowing dot product no longer
 * loses the update. The shifts are exact, but a product of two shifted entries far apart in size can underflow,
 * which is why they are the fallback and not the rule. Pure.
 */

import { dot } from "./linear-algebra-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

/** The inverse Hessian, and whether an update has been made to it since it was last the identity. */
export interface InverseHessian {
  inverse: number[][];
  learned: boolean;
}

/** A vector as `unit` × 2^`exponent`. */
interface Shifted {
  unit: readonly number[];
  exponent: number;
}

const shiftedBy = (value: number, exponent: number): number => (exponent === 0 ? value : timesPowerOfTwo(value, exponent));

const shifted = (v: readonly number[]): Shifted => {
  const exponent = scaleExponent(v);
  return { unit: v.map((value) => shiftedBy(value, -exponent)), exponent };
};

/** s, y and g as they are where the plain formulas stay finite, else each shifted. */
function terms(s: readonly number[], y: readonly number[], g: readonly number[]): Shifted[] {
  const [sy, yy] = [dot(s, y), dot(y, y)];
  const plain = [sy, yy, dot(g, s), sy / yy].every(Number.isFinite);
  return plain ? [s, y, g].map((unit) => ({ unit, exponent: 0 })) : [s, y, g].map(shifted);
}

/** L-BFGS-B's skip test s·y > ε·|g·s|, with both sides divided by |s| |y|; a curvature that is no finite number is
 *  skipped too. */
function hasCurvature(s: Shifted, y: Shifted, g: Shifted): boolean {
  const curvature = dot(s.unit, y.unit);
  if (!(curvature > 0 && Number.isFinite(curvature))) return false;
  return curvature > shiftedBy(Number.EPSILON * Math.abs(dot(g.unit, s.unit)), g.exponent - y.exponent);
}

/** (I − ρ y sᵀ)ᵀ H (I − ρ y sᵀ) + ρ s sᵀ with ρ = 1 / s·y, in the terms given, each factor in the order that keeps it
 *  the exact shift of (yᵢ / s·y)·sⱼ and (sᵢ / s·y)·sⱼ. */
function productForm(inverse: number[][], s: Shifted, y: Shifted, curvature: number): number[][] {
  const v = s.unit.map((_value, i) => s.unit.map((sj, j) => (i === j ? 1 : 0) - ((y.unit[i] ?? 0) / curvature) * sj));
  const hv = inverse.map((row) => s.unit.map((_value, j) => row.reduce((sum, value, k) => sum + value * (v[k]?.[j] ?? 0), 0)));
  return s.unit.map((si, i) =>
    s.unit.map((sj, j) => hv.reduce((sum, row, k) => sum + (v[k]?.[i] ?? 0) * (row[j] ?? 0), 0) + shiftedBy((si / curvature) * sj, s.exponent - y.exponent)),
  );
}

/** The BFGS update of the inverse Hessian from step s and gradient change y, the first one made from (s·y / y·y)·I
 *  as L-BFGS-B scales its first matrix; skipped, matrix and all, unless s·y > ε·|g·s|, L-BFGS-B's own skip. */
export function bfgsUpdated(state: InverseHessian, s: readonly number[], y: readonly number[], gradientBefore: readonly number[]): InverseHessian {
  const [step, change, gradient] = terms(s, y, gradientBefore);
  if (step === undefined || change === undefined || gradient === undefined || !hasCurvature(step, change, gradient)) {
    return { inverse: state.inverse, learned: state.learned };
  }
  const curvature = dot(step.unit, change.unit);
  const scale = shiftedBy(curvature / dot(change.unit, change.unit), step.exponent - change.exponent);
  const inverse = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  return { inverse: productForm(inverse, step, change, curvature), learned: true };
}
