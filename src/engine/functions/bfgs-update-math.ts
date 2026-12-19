/**
 * BFGS's update of the inverse Hessian as L-BFGS-B makes it: the plain formulas wherever s·y, y·y, g·s and s·y / y·y
 * are finite and so is every entry they give, so the result is their double; and only where one is not, the same
 * formulas on s, y and g each shifted by the power of two that brings its largest entry into [1, 2), so an
 * overflowing dot product or quotient no longer loses the update. The shifts are exact, but a product of two shifted
 * entries far apart in size can underflow, which is why they are the fallback and not the rule.
 * Contract: L-BFGS-B's own arithmetic. Inputs whose intermediates are not doubles even after the fallback, or whose
 * rounding the textbook product form magnifies (an H scaled far from the new curvature), are outside it. Pure.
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

/** Whether s·y, y·y, g·s and s·y / y·y, the plain formulas' dot products and scale, are all doubles. */
function plainTermsFinite(s: readonly number[], y: readonly number[], g: readonly number[]): boolean {
  const [sy, yy] = [dot(s, y), dot(y, y)];
  return [sy, yy, dot(g, s), sy / yy].every(Number.isFinite);
}

const allFinite = (matrix: readonly (readonly number[])[]): boolean => matrix.every((row) => row.every(Number.isFinite));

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
  const plain = plainTermsFinite(s, y, gradientBefore) ? updatedIn(state, s, y, gradientBefore, plainTerm) : undefined;
  const inverse = plain === undefined || (plain !== null && !allFinite(plain)) ? updatedIn(state, s, y, gradientBefore, shifted) : plain;
  return inverse === null ? { inverse: state.inverse, learned: state.learned } : { inverse, learned: true };
}

const plainTerm = (v: readonly number[]): Shifted => ({ unit: v, exponent: 0 });

/** The updated inverse with s, y and g taken as `asTerm` gives them; null where L-BFGS-B's skip test skips it. */
function updatedIn(
  state: InverseHessian,
  s: readonly number[],
  y: readonly number[],
  g: readonly number[],
  asTerm: (v: readonly number[]) => Shifted,
): number[][] | null {
  const [step, change, gradient] = [asTerm(s), asTerm(y), asTerm(g)];
  if (!hasCurvature(step, change, gradient)) return null;
  const curvature = dot(step.unit, change.unit);
  const scale = shiftedBy(curvature / dot(change.unit, change.unit), step.exponent - change.exponent);
  const inverse = state.learned ? state.inverse : state.inverse.map((row) => row.map((value) => value * scale));
  return productForm(inverse, step, change, curvature);
}
