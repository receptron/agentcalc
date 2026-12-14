/**
 * Whether a point is a strict local maximum of a smooth function, judged from central differences: the Hessian is
 * negative definite there, and the Newton step to the exact maximum is short. Pure.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { cholesky } from "./linear-algebra-math";
import type { Matrix } from "./matrix-math";
import { choleskySolved } from "./triangular-solve-math";

interface Derivatives {
  gradient: number[];
  hessian: Matrix;
}

const unit = (size: number, index: number, length: number): number[] => Array.from({ length: size }, (_, k) => (k === index ? length : 0));
const plus = (a: number[], b: number[]): number[] => a.map((value, k) => value + (b[k] ?? 0));

/** The coordinates along which `f` changes by more than `noise` a `step` either way from the origin; a change that is
 *  not finite counts. */
export function movingCoordinates(f: (u: number[]) => number, size: number, step: number, noise: number): number[] {
  const centre = f(Array.from({ length: size }, () => 0));
  const changes = (k: number) => [step, -step].some((length) => !(Math.abs(f(unit(size, k, length)) - centre) <= noise));
  return Array.from({ length: size }, (_, k) => k).filter(changes);
}

/** `f` on the `coordinates` alone, the others held at 0. */
export const onCoordinates =
  (f: (u: number[]) => number, size: number, coordinates: number[]) =>
  (v: number[]): number =>
    f(Array.from({ length: size }, (_, k) => v[coordinates.indexOf(k)] ?? 0));

/** The gradient and Hessian of `f` at the origin of its `size` coordinates, by central differences of width `step`. */
export function centralDerivatives(f: (u: number[]) => number, size: number, step: number): Derivatives {
  const origin = Array.from({ length: size }, () => 0);
  const centre = f(origin);
  const at = (i: number, si: number, j: number, sj: number) => f(plus(unit(size, i, si * step), unit(size, j, sj * step)));
  const gradient = origin.map((_, i) => (f(unit(size, i, step)) - f(unit(size, i, -step))) / (2 * step));
  const hessian = origin.map((_, i) =>
    origin.map((__, j) =>
      i === j
        ? (f(unit(size, i, step)) - 2 * centre + f(unit(size, i, -step))) / (step * step)
        : (at(i, 1, j, 1) - at(i, 1, j, -1) - at(i, -1, j, 1) + at(i, -1, j, -1)) / (4 * step * step),
    ),
  );
  return { gradient, hessian };
}

/** The Newton step to the maximum, −H⁻¹·g, when H is negative definite; null where it is not (no maximum nearby). */
export function stepToMaximum({ gradient, hessian }: Derivatives): number[] | null {
  if (![...gradient, ...hessian.flat()].every(Number.isFinite)) return null;
  const lower = cholesky(hessian.map((row) => row.map((value) => -value)));
  return isSpreadsheetErrorValue(lower) ? null : choleskySolved(lower, gradient);
}
