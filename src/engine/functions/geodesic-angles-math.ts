/**
 * The angle arithmetic of GeographicLib (Charles Karney, MIT licence; geographiclib 2.1's geomath.py),
 * transcribed for the inverse geodesic in geodesic-math.ts: exact reductions of degrees, sines and cosines
 * of degrees reduced to a quadrant first, and an error-free sum.
 */

const FULL_TURN = 360;
const HALF_TURN = 180;
const QUARTER_TURN = 90;
const QUADRANTS = 4;
const DEGREE = Math.PI / HALF_TURN;
// AngRound: angles below this are rounded so that tiny ones underflow to exactly 0.
const ROUNDING_STEP = 1 / 16;

export interface SinCos {
  sin: number;
  cos: number;
}

/** Python's round: the nearest whole number, a half to the even one. */
function roundHalfEven(value: number): number {
  const below = Math.floor(value);
  const fraction = value - below;
  if (fraction !== 0.5) return Math.round(value);
  return below % 2 === 0 ? below : below + 1;
}

/** math.remainder(x, y) for y > 0: x less the nearest multiple of y, in [−y/2, y/2]; exact. */
function remainder(x: number, y: number): number {
  if (!Number.isFinite(x)) return Number.NaN;
  const r = x % y;
  if (Math.abs(r) < y / 2) return r;
  if (Math.abs(r) > y / 2) return r - Math.sign(r) * y;
  // A tie: IEEE's remainder takes the even quotient, so an odd truncated one moves to its neighbour.
  return ((x - r) / y) % 2 === 0 ? r : r - Math.sign(r) * y;
}

/** The error-free sum: s = u + v rounded, and t the part rounding lost. */
function exactSum(u: number, v: number): { sum: number; error: number } {
  const sum = u + v;
  const up = sum - v;
  const vpp = sum - up;
  const error = sum === 0 ? sum : 0 - (up - u + (vpp - v));
  return { sum, error };
}

/** AngRound: small angles rounded so they underflow to 0 rather than leaving a residue. */
export function angRound(x: number): number {
  const y = Math.abs(x);
  return copySign(y < ROUNDING_STEP ? ROUNDING_STEP - (ROUNDING_STEP - y) : y, x);
}

/** AngDiff: y − x reduced to [−180, 180] exactly, as a sum and its rounding error. */
export function angDiff(x: number, y: number): { sum: number; error: number } {
  const first = exactSum(remainder(-x, FULL_TURN), remainder(y, FULL_TURN));
  const second = exactSum(remainder(first.sum, FULL_TURN), first.error);
  if (second.sum !== 0 && Math.abs(second.sum) !== HALF_TURN) return second;
  const direction = second.error === 0 ? y - x : -second.error;
  return { sum: copySign(second.sum, direction), error: second.error };
}

/** Python's math.copysign: the magnitude of x with the sign of y, −0 counted as negative. */
export const copySign = (x: number, y: number): number => (y < 0 || Object.is(y, -0) ? -Math.abs(x) : Math.abs(x));

/** Turns the sine and cosine of r into those of r + 90°·quadrant. */
function intoQuadrant(sin: number, cos: number, quadrant: number, x: number): SinCos {
  const turn = ((quadrant % QUADRANTS) + QUADRANTS) % QUADRANTS;
  const rotated = [
    { sin, cos },
    { sin: cos, cos: -sin },
    { sin: -sin, cos: -cos },
    { sin: -cos, cos: sin },
  ][turn] ?? { sin, cos };
  return { sin: rotated.sin === 0 ? copySign(rotated.sin, x) : rotated.sin, cos: rotated.cos + 0 };
}

/** sincosd: the sine and cosine of x degrees, reduced to within 45° of a quadrant first. */
export function sinCosDegrees(x: number): SinCos {
  const reduced = Number.isFinite(x) ? x % FULL_TURN : Number.NaN;
  const quadrant = Number.isNaN(reduced) ? 0 : roundHalfEven(reduced / QUARTER_TURN);
  const radians = (reduced - QUARTER_TURN * quadrant) * DEGREE;
  return intoQuadrant(Math.sin(radians), Math.cos(radians), quadrant, x);
}

/** sincosde: the sine and cosine of x + t degrees, x within [−180, 180] and t its small correction. */
export function sinCosDegreesError(x: number, t: number): SinCos {
  const quadrant = Number.isFinite(x) ? roundHalfEven(x / QUARTER_TURN) : 0;
  const radians = angRound(x - QUARTER_TURN * quadrant + t) * DEGREE;
  return intoQuadrant(Math.sin(radians), Math.cos(radians), quadrant, x);
}

/** A two-vector scaled to length 1. */
export function normalised(x: number, y: number): SinCos {
  const length = Math.hypot(x, y);
  return { sin: x / length, cos: y / length };
}

/** polyval: the polynomial whose coefficients (highest power first) start at `from`, of degree `degree`, at x. */
export function polynomialAt(degree: number, coefficients: readonly number[], from: number, x: number): number {
  if (degree < 0) return 0;
  const tail = coefficients.slice(from + 1, from + degree + 1);
  return tail.reduce((sum, coefficient) => sum * x + coefficient, coefficients[from] ?? 0);
}
