/**
 * A coefficient row found over x divided by 2^exponent, answered in x's units where the coefficient is known exactly:
 * the coefficient and the interval's ends are rounded once there, from the exact value and the scaled reach, so a
 * subnormal answer is not rounded twice and the interval still holds the coefficient. Pure.
 */

import type { CellValue } from "../types";
import { nearestOf, plus, type Rational, ratio, UNIT_EXPONENT, unitsOf } from "./exactRational";
import { finiteOrDivZero, rowInColumnUnits } from "./tested-coefficients-math";

const COEFFICIENT_CELL = 1;
const LOWER_CELL = 5;

/** The double reach as an exact rational. */
const exactly = (value: number): Rational => ratio(unitsOf(value), 1n << BigInt(UNIT_EXPONENT));

/** The row in x's units, its coefficient and interval's ends from the exact coefficient and the scaled reach. */
export function exactlyRestoredRow(scaledRow: readonly CellValue[], exact: Rational, reach: number, exponent: number): CellValue[] {
  const restored = rowInColumnUnits(scaledRow, exponent);
  const ends = Number.isFinite(reach)
    ? [-reach, reach].map((side) => finiteOrDivZero(nearestOf(plus(exact, exactly(side)), exponent)))
    : restored.slice(LOWER_CELL);
  return [...restored.slice(0, COEFFICIENT_CELL), nearestOf(exact, exponent), ...restored.slice(COEFFICIENT_CELL + 1, LOWER_CELL), ...ends];
}
