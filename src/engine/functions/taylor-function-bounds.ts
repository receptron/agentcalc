/**
 * What a consumer reads of a function call's series. A function's recurrence rightly answers 0, or a subnormal with few
 * digits, for a coefficient below the normal doubles, but a later large factor would lift that value as if it were
 * exact. Such a coefficient is carried by the function's scaled bound where that bound shows a loss: it lies wholly below
 * the normal doubles, or excludes 0. It stands as exact where the bound is an exact 0 (a structural zero, as SIN's even
 * coefficients at 0), holds 0 at normal sizes (the recurrence's own rounding of a cancellation, as on main), or bounds
 * nothing. Consumers keep their plain answer only within a carried bound. Every other coefficient is taken as exact. Pure.
 */

import { scaledOf, scaledSum, type Piece } from "./exact-residual-math";
import { boundedStep, exact, isExactZero, isSupportedFactor, rounded, UNBOUNDED, type Bounded } from "./rangeKeptRecurrence";
import type { ScaledNumber } from "./scaledNumber";
import { recoveryPowerSeries, viewPowerSeries } from "./taylor-power-start-math";
import { boundedVariablePower } from "./taylor-variable-power-math";
import { nestedRouteName } from "./taylor-nested-bounds";
import { boundedQuotientSeries, negated, reciprocal, type SeriesView } from "./taylor-rational-bounds";
import { boundedExpSeries, boundedLnSeries, boundedSineCosine, constantSeries, type Series } from "./taylor-series-math";
import { arcCosine, arcSine, inverseHyperbolicCosine } from "./trigonometry-math";
import type { SpreadsheetError } from "../spreadsheet-errors";

type BoundedRule = (args: readonly Series[]) => readonly Bounded[] | null;

/** A rule of one argument; null for a call of any other arity. */
const unary =
  (rule: (a: Series) => readonly Bounded[] | null): BoundedRule =>
  (args) => {
    const [a] = args;
    return args.length === 1 && a !== undefined ? rule(a) : null;
  };

/** LN(a)/LN(base), each logarithm bounded from its rounded start, and the quotient worked on those bounds. */
function boundedLogarithm(a: Series, base: Series): readonly Bounded[] | null {
  const [lnA, lnBase] = [boundedLnSeries(a), boundedLnSeries(base)];
  return lnA === null || lnBase === null ? null : boundedQuotientSeries(lnA, lnBase);
}

const DEFAULT_LOG_BASE = 10;
const commonLogarithm = (a: Series): readonly Bounded[] | null => boundedLogarithm(a, constantSeries(DEFAULT_LOG_BASE, a.length));

type QuotientOfPair = (pair: { sine: Bounded[]; cosine: Bounded[] }, one: readonly Bounded[]) => [readonly Bounded[], readonly Bounded[]];

/** TAN, COT, SEC or CSC: a quotient of the circular sine and cosine, worked on their bounds. */
const circularQuotient = (pick: QuotientOfPair): BoundedRule =>
  unary((a) => {
    const pair = boundedSineCosine(a, false);
    const one = a.map((_, k) => exact(k === 0 ? 1 : 0));
    return pair === null ? null : boundedQuotientSeries(...pick(pair, one));
  });

const SQUARE_ROOT = 1 / 2;

/** a^m by Miller's recurrence from its bounded start; null where a₀ is not above 0, where a^m may not be analytic. */
const boundedConstantPower = (a: Series, m: number, series: (a: Series, m: number) => Bounded[]): readonly Bounded[] | null =>
  (a[0] ?? 0) > 0 && a.every(Number.isFinite) && Number.isFinite(m) ? series(a, m) : null;

const isConstant = (series: Series): boolean => series.slice(1).every((c) => c === 0);

/** A varying base to an exponent constant to the order kept; a varying exponent has no bounded route here. */
// A constant base's power is read as an input double, as before: its own underflow is #852's, and exact subnormal powers stay exact.
const boundedPower = ([a, exponent, ...rest]: readonly Series[]): readonly Bounded[] | null =>
  a === undefined || exponent === undefined || rest.length > 0 || isConstant(a) || !isConstant(exponent)
    ? null
    : boundedConstantPower(a, exponent[0] ?? 0, viewPowerSeries);

/** A power's rule where its exponent varies; no worksheet name, so no call is read as it but through `viewRuleName`. */
export const VARYING_POWER = "POWER (varying exponent)";

/** A varying base to a varying exponent, as f^m·EXP((g − m)·LN f) with m = g₀; a constant base reads as before. */
const boundedVaryingPower = ([a, exponent, ...rest]: readonly Series[]): readonly Bounded[] | null =>
  a === undefined || exponent === undefined || rest.length > 0 || isConstant(a) || isConstant(exponent) ? null : boundedVariablePower(a, exponent);

// Math.atan, Math.tanh and the worksheet's inverse functions are within an ulp or two of the exact value.
const ELEMENTARY_START_ROUNDING = 4 * Number.EPSILON;

/** constant + sign·a², each coefficient's products exact and its sum rounded once, so a radicand near 0 keeps its digits. */
const boundedRadicand = (a: Series, constant: number, sign: number): Bounded[] =>
  a.map((_, k) =>
    boundedStep({
      products: [...(k === 0 ? [[exact(constant)]] : []), ...Array.from({ length: k + 1 }, (_, i) => [exact(sign * (a[i] ?? 0)), exact(a[k - i] ?? 0)])],
      divisors: [],
    }),
  );

/** ATAN (sign 1) or ATANH (sign −1): f₀ from the worksheet's start, then f_k = (1/k)·Σ j·a_j·g_{k−j} over the bounded
 *  g = 1/(1 + sign·a²); null where the start is no finite number or g's divisor bound reaches 0. */
function boundedInverseTangent(a: Series, sign: number, start: number): readonly Bounded[] | null {
  const one = a.map((_, k) => exact(k === 0 ? 1 : 0));
  const g = Number.isFinite(start) && a.every(Number.isFinite) ? boundedQuotientSeries(one, boundedRadicand(a, 1, sign)) : null;
  if (g === null) return null;
  const tail = (k: number): Bounded =>
    boundedStep({ products: Array.from({ length: k }, (_, i) => [exact(i + 1), exact(a[i + 1] ?? 0), g[k - i - 1] ?? UNBOUNDED]), divisors: [k] });
  return a.map((_, k) => (k === 0 ? rounded(scaledOf(start), ELEMENTARY_START_ROUNDING) : tail(k)));
}

const SQUARE_ROOT_ROUNDING = 2 * Number.EPSILON;
// The root's spread is worked in rounded arithmetic; this keeps it above what it bounds.
const ROOT_MARGIN = 1 + 2 ** -30;

/** √r within its bound, for r above 0 throughout it: |√(v + Δ) − √v| ≤ δ/√v, plus the root's rounding; null otherwise. */
function boundedRoot({ value, uncertainty }: Bounded): Bounded | null {
  if (!(value.mantissa > 0) || !excludesZero({ value, uncertainty })) return null;
  const given = scaledOf(value.mantissa, value.exponent);
  const even = given.exponent % 2 === 0 ? given : { mantissa: 2 * given.mantissa, exponent: given.exponent - 1 };
  const root = scaledOf(Math.sqrt(even.mantissa), even.exponent / 2);
  const spread = scaledSum([
    [(ROOT_MARGIN * uncertainty.mantissa) / root.mantissa, uncertainty.exponent - root.exponent],
    [SQUARE_ROOT_ROUNDING * root.mantissa, root.exponent],
  ]);
  return { value: root, uncertainty: spread };
}

/** h = √r from h² = r: h_k = (r_k − Σ_{0<i<k} h_i·h_{k−i})/(2h₀); null where r₀'s bound reaches 0. */
function boundedRootSeries(r: readonly Bounded[]): Bounded[] | null {
  const start = boundedRoot(r[0] ?? UNBOUNDED);
  const inverse = start === null ? null : reciprocal(start);
  if (start === null || inverse === null) return null;
  const term = (h: readonly Bounded[], k: number, i: number): Bounded[] => [negated(h[i] ?? UNBOUNDED), h[k - i] ?? UNBOUNDED, inverse];
  return r.reduce<Bounded[]>((h, rk, k) => {
    h.push(k === 0 ? start : boundedStep({ products: [[rk, inverse], ...Array.from({ length: k - 1 }, (_, i) => term(h, k, i + 1))], divisors: [2] }));
    return h;
  }, []);
}

interface RootInverse {
  start: (a0: number) => number | SpreadsheetError;
  constant: number;
  sign: number;
  direction: number;
}

/** ASIN, ACOS, ASINH or ACOSH: f₀ from the worksheet's start, then f_k = q_{k−1}/k for the bounded q = direction·a′/√r,
 *  r = constant + sign·a²; null where the start is no finite number or r's bound reaches 0 (an endpoint). */
const rootInverse = ({ start, constant, sign, direction }: RootInverse): BoundedRule =>
  unary((a) => {
    const value = start(a[0] ?? 0);
    const root = typeof value === "number" && Number.isFinite(value) && a.every(Number.isFinite) ? boundedRootSeries(boundedRadicand(a, constant, sign)) : null;
    const slope = a.map((_, k) => boundedStep({ products: [[exact(direction * (k + 1)), exact(a[k + 1] ?? 0)]], divisors: [] }));
    const q = root === null ? null : boundedQuotientSeries(slope, root);
    if (typeof value !== "number" || q === null) return null;
    return a.map((_, k) =>
      k === 0 ? rounded(scaledOf(value), ELEMENTARY_START_ROUNDING) : boundedStep({ products: [[q[k - 1] ?? UNBOUNDED]], divisors: [k] }),
    );
  });

/** sech²(a₀) = 4z/(1 + z)², z = e^{−2|a₀|} from EXP's bounded start, so a slope below the doubles keeps its size; null
 *  where that start is past EXP's range or the bound leaves the supported form. */
function boundedSechSquared(a0: number): Bounded | null {
  if (a0 === 0) return exact(1);
  const z = boundedExpSeries([-2 * Math.abs(a0)])?.[0];
  const inverse = z === undefined ? null : reciprocal(boundedStep({ products: [[exact(1)], [z]], divisors: [] }));
  if (z === undefined || inverse === null) return null;
  const slope = boundedStep({ products: [[boundedStep({ products: [[exact(4), z]], divisors: [] }), inverse, inverse]], divisors: [] });
  return isSupportedFactor(slope) ? slope : null;
}

/** TANH from t′ = a′·u, u = 1 − t²: t_k = (1/k)·Σ j·a_j·u_{k−j} and u_m = −Σ t_i·t_{m−i}, worked in turn from t₀ and
 *  the scaled sech²(a₀); null where that slope has no bound. */
function boundedTanh(a: Series): readonly Bounded[] | null {
  const a0 = a[0] ?? 0;
  const slope = a.every(Number.isFinite) ? boundedSechSquared(a0) : null;
  if (slope === null) return null;
  const [t, u] = [[rounded(scaledOf(Math.tanh(a0)), ELEMENTARY_START_ROUNDING)], [slope]];
  a.slice(1).forEach((_, index) => {
    const k = index + 1;
    t.push(boundedStep({ products: Array.from({ length: k }, (_, i) => [exact(i + 1), exact(a[i + 1] ?? 0), u[k - i - 1] ?? UNBOUNDED]), divisors: [k] }));
    u.push(boundedStep({ products: Array.from({ length: k + 1 }, (_, i) => [negated(t[i] ?? UNBOUNDED), t[k - i] ?? UNBOUNDED]), divisors: [] }));
  });
  return t;
}

const BOUNDED_RULES: Readonly<Record<string, BoundedRule>> = {
  EXP: unary(boundedExpSeries),
  LN: unary(boundedLnSeries),
  SIN: unary((a) => boundedSineCosine(a, false)?.sine ?? null),
  COS: unary((a) => boundedSineCosine(a, false)?.cosine ?? null),
  SINH: unary((a) => boundedSineCosine(a, true)?.sine ?? null),
  COSH: unary((a) => boundedSineCosine(a, true)?.cosine ?? null),
  LOG: ([a, base, ...rest]) => (a === undefined || rest.length > 0 ? null : base === undefined ? commonLogarithm(a) : boundedLogarithm(a, base)),
  LOG10: unary(commonLogarithm),
  TAN: circularQuotient(({ sine, cosine }) => [sine, cosine]),
  COT: circularQuotient(({ sine, cosine }) => [cosine, sine]),
  SEC: circularQuotient(({ cosine }, one) => [one, cosine]),
  CSC: circularQuotient(({ sine }, one) => [one, sine]),
  SQRT: unary((a) => boundedConstantPower(a, SQUARE_ROOT, recoveryPowerSeries)),
  POWER: boundedPower,
  [VARYING_POWER]: boundedVaryingPower,
  ATAN: unary((a) => boundedInverseTangent(a, 1, Math.atan(a[0] ?? 0))),
  ATANH: unary((a) => boundedInverseTangent(a, -1, Math.atanh(a[0] ?? 0))),
  ASIN: rootInverse({ start: arcSine, constant: 1, sign: -1, direction: 1 }),
  ACOS: rootInverse({ start: arcCosine, constant: 1, sign: -1, direction: -1 }),
  ASINH: rootInverse({ start: Math.asinh, constant: 1, sign: 1, direction: 1 }),
  ACOSH: rootInverse({ start: inverseHyperbolicCosine, constant: -1, sign: 1, direction: 1 }),
  TANH: unary(boundedTanh),
};

/** The rules with a bounded route, in the order they were given one. A route's bound can vouch for a lift an earlier
 *  route's refused, so each generation (below) is read on its own and every refusal any of them makes stands. */
const FIRST_ROUTES = ["EXP", "LN", "SIN", "COS", "SINH", "COSH"];
const SECOND_ROUTES = [...FIRST_ROUTES, "LOG", "LOG10"];
const THIRD_ROUTES = [...SECOND_ROUTES, "TAN", "COT", "SEC", "CSC"];
const FOURTH_ROUTES = [...THIRD_ROUTES, "SQRT"];
/** POWER names both `^` and POWER(): a power the rational bounds take (a whole one from 0 to 64) keeps their view. */
const FIFTH_ROUTES = [...FOURTH_ROUTES, "POWER"];
const SIXTH_ROUTES = [...FIFTH_ROUTES, "ATAN", "ATANH"];
const SEVENTH_ROUTES = [...SIXTH_ROUTES, "ASIN", "ACOS", "ASINH", "ACOSH"];
const EIGHTH_ROUTES = [...SEVENTH_ROUTES, "TANH"];
const NINTH_ROUTES = [...EIGHTH_ROUTES, VARYING_POWER];
/** A call to one of these whose argument lost a coefficient is read on that argument's bounds (taylor-nested-bounds.ts). */
const FIRST_NESTED = ["EXP", "SIN", "COS", "SINH", "COSH"].map(nestedRouteName);
export const ROUTE_GENERATIONS: readonly (readonly string[])[] = [
  FIRST_ROUTES,
  SECOND_ROUTES,
  THIRD_ROUTES,
  FOURTH_ROUTES,
  FIFTH_ROUTES,
  SIXTH_ROUTES,
  SEVENTH_ROUTES,
  EIGHTH_ROUTES,
  NINTH_ROUTES,
  [...NINTH_ROUTES, ...FIRST_NESTED],
];

/** Whether `name`'s rule has a bounded route here. */
export const hasBoundedRoute = (name: string): boolean => Object.hasOwn(BOUNDED_RULES, name);

/** The rule a call to `name` reads its view from: a power whose exponent varies takes VARYING_POWER's where `routes` has it. */
// Earlier generations read such a power as unrouted, as before, so every refusal they make stands.
export const viewRuleName = (name: string, args: readonly Series[], routes: readonly string[]): string =>
  name === "POWER" && routes.includes(VARYING_POWER) && !isConstant(args[1] ?? []) ? VARYING_POWER : name;

const SMALLEST_NORMAL_POWER = -1022;
const SMALLEST_NORMAL = 2 ** SMALLEST_NORMAL_POWER;

const mayHaveLost = (value: number): boolean => Math.abs(value) < SMALLEST_NORMAL;
// The route bounds nothing only past its exponent range, far below any value a lift by doubles brings back.
const isBounded = ({ uncertainty }: Bounded): boolean => Number.isFinite(uncertainty.mantissa);
const sizeOf = ({ mantissa, exponent }: ScaledNumber): Piece => [Math.abs(mantissa), exponent];
const isWhollyBelow = ({ value, uncertainty }: Bounded, power: number): boolean => scaledSum([sizeOf(value), sizeOf(uncertainty), [-1, power]]).mantissa < 0;
const excludesZero = ({ value, uncertainty }: Bounded): boolean =>
  scaledSum([sizeOf(value), [-Math.abs(uncertainty.mantissa), uncertainty.exponent]]).mantissa > 0;
// A bound that reaches normal sizes and holds 0 is taken as the recurrence's own rounding (a cancellation), as on main; an underflow it hides stands.
const showsLoss = (bound: Bounded): boolean => isBounded(bound) && !isExactZero(bound) && (isWhollyBelow(bound, SMALLEST_NORMAL_POWER) || excludesZero(bound));
// A bound proving a coefficient exactly 0 vouches for a plain 0 only: a nonzero plain value there is a rounding residue.
const contradictsZero = (value: number, bound: Bounded): boolean => value !== 0 && isExactZero(bound);
// A coefficient may stand without a bound only where the rule's own range says so; a fail-closed rule needs a finite one.
const standsAsExact = (value: number, bound: Bounded, failsClosed: boolean): boolean =>
  !mayHaveLost(value) || ((!failsClosed || isBounded(bound)) && !showsLoss(bound) && !contradictsZero(value, bound));
// The power route's start and weights reach past its carried exponents for a huge exponent, so it vouches only by a bound.
const FAILS_CLOSED: ReadonlySet<string> = new Set(["POWER", VARYING_POWER]);

/** The view of a call to `name` on `args` that answered `plain`; null where its rule has no bounded route here, or none of
 *  its coefficients is 0 or below the normal doubles, or the route takes no part: the plain coefficients stand as exact. */
export function functionView(name: string, args: readonly Series[], plain: Series): SeriesView | null {
  const rule = hasBoundedRoute(name) ? BOUNDED_RULES[name] : undefined;
  if (rule === undefined || !plain.some(mayHaveLost)) return null;
  const bounded = rule(args);
  if (bounded === null) return null;
  const boundAt = (k: number): Bounded => bounded[k] ?? UNBOUNDED;
  const trusted = plain.map((value, k) => standsAsExact(value, boundAt(k), FAILS_CLOSED.has(name)));
  return { plain, trusted, bounds: () => plain.map((value, k) => (trusted[k] ? exact(value) : boundAt(k))) };
}
