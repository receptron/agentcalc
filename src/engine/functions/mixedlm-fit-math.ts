/**
 * MIXEDLM's fit: the (restricted) maximum likelihood Ψ, found as statsmodels finds it, by BFGS over the
 * Cholesky factor L of Ψ = LLᵀ from Ψ = I, then polished by Newton steps over L with the exact Hessian (the
 * chain rule from the analytic one over Ψ) while the likelihood does not fall. Over L a singular Ψ (a
 * variance at 0) is an ordinary point, so a maximum on the boundary is reached as sharply as one inside. Pure.
 */

import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dot } from "./linear-algebra-math";
import { inverse, type Matrix } from "./matrix-math";
import { curvatureAt, lowerPairs, type Curvature } from "./mixedlm-curvature-math";
import { profileAt, type MixedDesign, type Profile } from "./mixedlm-likelihood-math";
import { minimizeBfgs } from "./quasi-newton-math";

type Read<T> = T | SpreadsheetError;

const POLISH_STEPS = 20;
const MAX_HALVINGS = 30;
// A likelihood this share below the last still counts as not falling: rounding near the maximum.
const ROUNDING = 1e-12;
// A Newton step this small beside Ψ's entries ends the polish.
const STEP_TOLERANCE = 1e-12;
const MIN_GROUPS = 2;

/** The fit of y / unit, so that the quadratic form neither overflows nor underflows: Ψ (relative to the
 *  scale, the same for y), the profile there, and the curvature. */
export interface MixedFit {
  unit: number;
  psi: Matrix;
  profile: Profile;
  informationInverse: Matrix;
  curvature: Curvature;
}

/** Ψ from θ, its lower-triangle entries row by row. */
function psiOf(theta: readonly number[], size: number): Matrix {
  const psi = Array.from({ length: size }, () => Array.from({ length: size }, () => 0));
  lowerPairs(size).forEach(([i, j], a) => {
    const value = theta[a] ?? 0;
    (psi[i] ?? [])[j] = value;
    (psi[j] ?? [])[i] = value;
  });
  return psi;
}

/** Ψ = LLᵀ from L's lower-triangle entries. */
function psiFromFactor(factor: readonly number[], size: number): Matrix {
  const lower = psiOf(factor, size).map((row, i) => row.map((value, j) => (j <= i ? value : 0)));
  return lower.map((left) => lower.map((right) => dot(left, right)));
}

const lowerOf = (factor: readonly number[], size: number): Matrix => psiOf(factor, size).map((row, i) => row.map((value, j) => (j <= i ? value : 0)));

const delta = (left: number, right: number): number => (left === right ? 1 : 0);

/** ∂θ_(i,j)/∂L_(p,q) for θ_(i,j) = Σ_m L_im L_jm. */
const thetaJacobian = (lower: Matrix, pairs: readonly [number, number][]): Matrix =>
  pairs.map(([i, j]) => pairs.map(([p, q]) => delta(i, p) * (lower[j]?.[q] ?? 0) + delta(j, p) * (lower[i]?.[q] ?? 0)));

/** ∂²θ_(i,j)/∂L_(p,q)∂L_(r,s): constant, as θ is quadratic in L. */
const thetaSecond = ([i, j]: [number, number], [p, q]: [number, number], [r, s]: [number, number]): number =>
  delta(q, s) * (delta(i, p) * delta(j, r) + delta(j, p) * delta(i, r));

/** The gradient and Hessian over L by the chain rule from those over θ. */
function factorCurvature(curvature: Curvature, factor: readonly number[], size: number): { gradient: number[]; hessian: Matrix } {
  const pairs = lowerPairs(size);
  const jacobian = thetaJacobian(lowerOf(factor, size), pairs);
  const gradient = pairs.map((_, P) => curvature.gradient.reduce((sum, g, a) => sum + g * (jacobian[a]?.[P] ?? 0), 0));
  const hessian = pairs.map((left, P) =>
    pairs.map((right, Q) =>
      pairs.reduce((sum, pair, a) => {
        const through = pairs.reduce((inner, _, b) => inner + (curvature.hessian[a]?.[b] ?? 0) * (jacobian[b]?.[Q] ?? 0), 0);
        return sum + (jacobian[a]?.[P] ?? 0) * through + (curvature.gradient[a] ?? 0) * thetaSecond(pair, left, right);
      }, 0),
    ),
  );
  return { gradient, hessian };
}

/** The Newton step −H⁻¹g; null where the Hessian is singular. */
function newtonStep({ gradient, hessian }: { gradient: number[]; hessian: Matrix }): number[] | null {
  const inverted = inverse(hessian);
  return isSpreadsheetErrorValue(inverted) ? null : inverted.map((row) => -dot(row, gradient));
}

/** The first of L + step, + step/2, … whose likelihood does not fall. */
function steppedFactor(design: MixedDesign, factor: readonly number[], step: readonly number[], floor: number): number[] | null {
  const size = design.zs[0]?.length ?? 0;
  const tries = Array.from({ length: MAX_HALVINGS }, (_, halvings) => factor.map((value, a) => value + (step[a] ?? 0) / 2 ** halvings));
  return tries.find((candidate) => (profileAt(design, psiFromFactor(candidate, size))?.value ?? Number.NEGATIVE_INFINITY) >= floor) ?? null;
}

/** Newton over L from `start`, with the exact Hessian over L, until a step is negligible or none helps:
 *  unlike BFGS it reaches a maximum on the boundary of Ψ's cone (a singular Ψ) as sharply as one inside. */
function polished(design: MixedDesign, start: readonly number[]): number[] {
  const size = design.zs[0]?.length ?? 0;
  const state = { factor: [...start] };
  for (let step = 0; step < POLISH_STEPS; step++) {
    const fit = fitAt(design, psiFromFactor(state.factor, size));
    const direction = fit && newtonStep(factorCurvature(fit.curvature, state.factor, size));
    if (!fit || !direction) break;
    const floor = fit.profile.value - ROUNDING * (1 + Math.abs(fit.profile.value));
    const next = steppedFactor(design, state.factor, direction, floor);
    if (!next) break;
    const moved = next.some((value, a) => Math.abs(value - (state.factor[a] ?? 0)) > STEP_TOLERANCE * (1 + Math.abs(value)));
    state.factor = next;
    if (!moved) break;
  }
  return state.factor;
}

/** The profile, A⁻¹ and curvature at Ψ; null where the profile does not exist. */
function fitAt(design: MixedDesign, psi: Matrix): MixedFit | null {
  const profile = profileAt(design, psi);
  const informationInverse = profile && inverse(profile.information);
  if (!profile || !informationInverse || isSpreadsheetErrorValue(informationInverse)) return null;
  return { unit: 1, psi, profile, informationInverse, curvature: curvatureAt(design, profile, informationInverse, psi.length) };
}

/** The fit of y at unit size, so that the quadratic form neither overflows nor underflows. */
function fitUnitScale(design: MixedDesign): Read<MixedFit> {
  const size = design.zs[0]?.length ?? 0;
  const objective = (factor: readonly number[]): number => -(profileAt(design, psiFromFactor(factor, size))?.value ?? Number.NEGATIVE_INFINITY);
  const identityFactor = lowerPairs(size).map(([i, j]) => (i === j ? 1 : 0));
  const minimum = minimizeBfgs(objective, identityFactor);
  if (!minimum.converged) return NUM_ERROR;
  return fitAt(design, psiFromFactor(polished(design, minimum.point), size)) ?? NUM_ERROR;
}

/** MIXEDLM's fit: fewer than two groups is #DIV/0!, an optimiser that does not converge #NUM!. */
export function fitMixed(design: MixedDesign): Read<MixedFit> {
  if (design.groups.length < MIN_GROUPS) return DIV_ZERO_ERROR;
  const size = design.ys.reduce((largest, y) => Math.max(largest, Math.abs(y)), 0);
  if (!(size > 0 && Number.isFinite(size))) return NUM_ERROR;
  const fit = fitUnitScale({ ...design, ys: design.ys.map((y) => y / size) });
  return isSpreadsheetErrorValue(fit) ? fit : { ...fit, unit: size };
}
