// numpy's legacy `np.random.RandomState(seed)` and the draws of the families `simulate` and RANDOM.DRAW take
// from it, element for element as numpy makes them (numpy 2.5.2, `mtrand.pyx` and `legacy-distributions.c`).

import { boundedIndex, mersenneTwister } from "./mt19937";
import { betaDraw, standardExponential, standardGamma, weibullDraw, type FamilyStream } from "./numpy-legacy-families-math";

/** A distribution an input is drawn from. `lognormal`'s mean and sigma are those of the underlying normal. */
export type Distribution =
  | { distribution: "normal"; mean: number; sd: number }
  | { distribution: "uniform"; low: number; high: number }
  | { distribution: "triangular"; low: number; mode: number; high: number }
  | { distribution: "lognormal"; mean: number; sigma: number }
  | { distribution: "discrete"; values: number[]; probabilities: number[] }
  | { distribution: "gamma"; a: number; scale: number; loc: number }
  | { distribution: "weibull"; c: number; scale: number; loc: number }
  | { distribution: "expon"; scale: number; loc: number }
  | { distribution: "beta"; a: number; b: number; loc: number; scale: number }
  | { distribution: "pert"; low: number; mode: number; high: number }
  | { distribution: "empirical"; values: number[] };

/** The legacy stream: a double in [0, 1), a standard normal draw, and the raw 32-bit word `randint` masks. */
export interface LegacyStream extends FamilyStream {
  word: () => number;
}

const [HIGH_SHIFT, LOW_SHIFT] = [5, 6];
/** PERT's weight on the mode. */
const PERT_WEIGHT = 4;
/** 2^26 and 2^53: numpy's `next_double` joins 27 and 26 bits of two words into a 53-bit fraction. */
const [HIGH_SCALE, FRACTION_SCALE] = [67_108_864, 9_007_199_254_740_992];

/** The polar method's pair: two points in the unit square's [-1, 1) form, drawn again until inside the unit circle and not 0. */
function polarPair(double: () => number): [number, number, number] {
  for (;;) {
    const x1 = 2 * double() - 1;
    const x2 = 2 * double() - 1;
    const r2 = x1 * x1 + x2 * x2;
    if (r2 < 1 && r2 !== 0) return [x1, x2, r2];
  }
}

/** `np.random.RandomState(seed)`: its doubles, and `legacy_gauss`, which keeps the pair's second value for the next call. */
export function randomState(seed: number): LegacyStream {
  const nextWord = mersenneTwister(seed);
  const double = (): number => ((nextWord() >>> HIGH_SHIFT) * HIGH_SCALE + (nextWord() >>> LOW_SHIFT)) / FRACTION_SCALE;
  const kept = { has: false, value: 0 };
  const gauss = (): number => {
    if (kept.has) {
      kept.has = false;
      return kept.value;
    }
    const [x1, x2, r2] = polarPair(double);
    const f = Math.sqrt((-2 * Math.log(r2)) / r2);
    kept.value = f * x1;
    kept.has = true;
    return f * x2;
  };
  return { double, gauss, word: nextWord };
}

/** numpy's `random_triangular`; a constant at low = high, which numpy refuses, still taking its draw. */
function triangularDraw(stream: LegacyStream, low: number, mode: number, high: number): number {
  const u = stream.double();
  if (low === high) return low;
  const base = high - low;
  const leftBase = mode - low;
  if (u <= leftBase / base) return low + Math.sqrt(u * (leftBase * base));
  return high - Math.sqrt((1 - u) * ((high - mode) * base));
}

/** `choice(values, p=probabilities)`'s cumulative weights: the running sum, divided by its last. */
export function cumulativeShares(probabilities: number[]): number[] {
  const sum = { running: 0 };
  const running = probabilities.map((share) => (sum.running += share));
  const total = sum.running;
  return running.map((each) => each / total);
}

/** `cdf.searchsorted(u, side="right")`: how many cumulative weights are at most u, the drawn value's index. */
const indexAbove = (shares: number[], u: number): number => {
  const found = shares.findIndex((share) => share > u);
  return found === -1 ? shares.length - 1 : found;
};

/** PERT's beta shapes: 1 + 4 times the share of the range on each side of the mode. */
export const pertShapes = (low: number, mode: number, high: number): [number, number] => [
  1 + (PERT_WEIGHT * (mode - low)) / (high - low),
  1 + (PERT_WEIGHT * (high - mode)) / (high - low),
];

/** `choice(values)` without weights: `randint(0, n)`, numpy's masked rejection on raw words; none for one value. */
const empiricalDraw = (stream: LegacyStream, values: number[]): number => values[boundedIndex(stream.word, values.length - 1)] ?? Number.NaN;

/** One draw of gamma, weibull or expon, as `rs.gamma(a, scale) + loc` and the like; null for the others. */
function exponentialFamilyDraw(stream: LegacyStream, given: Distribution): (() => number) | null {
  switch (given.distribution) {
    case "gamma":
      return () => given.scale * standardGamma(stream, given.a) + given.loc;
    case "weibull":
      return () => weibullDraw(stream, given.c) * given.scale + given.loc;
    case "expon":
      return () => given.scale * standardExponential(stream) + given.loc;
    default:
      return null;
  }
}

/** One draw of beta, PERT (a scaled beta) or a data range; null for the others. */
function betaOrDataDraw(stream: LegacyStream, given: Distribution): (() => number) | null {
  switch (given.distribution) {
    case "beta":
      return () => given.loc + given.scale * betaDraw(stream, given.a, given.b);
    case "pert": {
      const [a, b] = pertShapes(given.low, given.mode, given.high);
      return () => given.low + (given.high - given.low) * betaDraw(stream, a, b);
    }
    case "empirical":
      return () => empiricalDraw(stream, given.values);
    default:
      return null;
  }
}

/** One draw of the other families, as numpy's method of that name takes it. */
function classicDraw(stream: LegacyStream, given: Distribution): () => number {
  switch (given.distribution) {
    case "normal":
      return () => given.mean + given.sd * stream.gauss();
    case "uniform":
      return () => given.low + (given.high - given.low) * stream.double();
    case "triangular":
      return () => triangularDraw(stream, given.low, given.mode, given.high);
    case "lognormal":
      return () => Math.exp(given.mean + given.sigma * stream.gauss());
    case "discrete": {
      const shares = cumulativeShares(given.probabilities);
      return () => given.values[indexAbove(shares, stream.double())] ?? Number.NaN;
    }
    default:
      return () => Number.NaN;
  }
}

/** `count` draws of one input, from the stream as numpy's method of that name takes them. */
export function drawsOf(stream: LegacyStream, given: Distribution, count: number): number[] {
  return Array.from({ length: count }, exponentialFamilyDraw(stream, given) ?? betaOrDataDraw(stream, given) ?? classicDraw(stream, given));
}
