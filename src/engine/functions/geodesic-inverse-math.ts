/**
 * Karney's inverse geodesic for the distance: geographiclib 2.1's _GenInverse, _InverseStart and _Lambda12
 * (Charles Karney, MIT licence), step for step. The points are put in a standard position (first latitude
 * the larger and negative, longitude difference in [0, 180]), then the meridian, the equator, a short line
 * and the general case each find σ12; the general case solves for the azimuth by Newton's method, falling
 * back on bisection, as geodesic.py does.
 */

import { angDiff, angRound, copySign, normalised, sinCosDegrees, sinCosDegreesError, type SinCos } from "./geodesic-angles-math";
import { distanceOnly, lengths, reducedOnly, TINY, TOL0, TOL2, WGS84, type Ellipsoid, type Parallel, type Sigmas } from "./geodesic-math";
import { a3At, astroid, c3At, sinCosSeries } from "./geodesic-series-math";

const HALF_TURN = 180;
const QUARTER_TURN = 90;
const DEGREE = Math.PI / HALF_TURN;
const TOL1 = 200 * TOL0;
const X_THRESHOLD = 1000 * TOL2;
const NEWTON_ITERATIONS = 20;
// geodesic.py: maxit1 + the digits of a double + 10 bisections at most.
const ALL_ITERATIONS = NEWTON_ITERATIONS + 53 + 10;
const SHORT_LINE = 0.5;
const ASTROID_REACH = 6;
const NEWTON_SLACK = 8;
const NEWTON_SETTLED = 16;

/** The pair in standard position: both parallels, the longitude difference λ12 (radians, its sine and cosine, and 180° − it). */
interface Pair {
  p1: Parallel;
  p2: Parallel;
  lam12: number;
  slam12: number;
  clam12: number;
  lon12s: number;
  lat1: number;
}

function parallelOf(lat: number, e: Ellipsoid): Parallel {
  const { sin, cos } = sinCosDegrees(lat);
  const unit = normalised(sin * e.f1, cos);
  return { sbet: unit.sin, cbet: Math.max(TINY, unit.cos), dn: 0 };
}

/** _GenInverse's set-up: latitudes swapped and signed so the first is the larger and not above 0. */
function standardPair(lat1: number, lon1: number, lat2: number, lon2: number, e: Ellipsoid): Pair {
  const difference = angDiff(lon1, lon2);
  const lonsign = copySign(1, difference.sum);
  const lon12 = lonsign * difference.sum;
  const lon12e = lonsign * difference.error;
  const { sin: slam12, cos: clam12 } = sinCosDegreesError(lon12, lon12e);
  const [first, second] = Math.abs(angRound(lat1)) < Math.abs(angRound(lat2)) ? [angRound(lat2), angRound(lat1)] : [angRound(lat1), angRound(lat2)];
  const latsign = copySign(1, -first);
  const parallels = matchedParallels(parallelOf(first * latsign, e), parallelOf(second * latsign, e), e);
  return { ...parallels, lam12: lon12 * DEGREE, slam12, clam12, lon12s: HALF_TURN - lon12 - lon12e, lat1: first * latsign };
}

/** Makes symmetric or equal parallels exactly so, then adds each one's dn. */
function matchedParallels(p1: Parallel, p2: Parallel, e: Ellipsoid): { p1: Parallel; p2: Parallel } {
  const second =
    p1.cbet < -p1.sbet
      ? p2.cbet === p1.cbet
        ? { ...p2, sbet: copySign(p1.sbet, p2.sbet) }
        : p2
      : Math.abs(p2.sbet) === -p1.sbet
        ? { ...p2, cbet: p1.cbet }
        : p2;
  const withDn = (p: Parallel): Parallel => ({ ...p, dn: Math.sqrt(1 + e.ep2 * p.sbet * p.sbet) });
  return { p1: withDn(p1), p2: withDn(second) };
}

/** The distance in metres between two points given in degrees; NaN for a latitude outside [−90, 90]. */
export function geodesicDistance(lat1: number, lon1: number, lat2: number, lon2: number, e: Ellipsoid = WGS84): number {
  if (!(Math.abs(lat1) <= QUARTER_TURN && Math.abs(lat2) <= QUARTER_TURN)) return Number.NaN;
  const pair = standardPair(lat1, lon1, lat2, lon2, e);
  const meridian = pair.lat1 === -QUARTER_TURN || pair.slam12 === 0 ? meridianDistance(pair, e) : null;
  if (meridian !== null) return 0 + meridian;
  if (pair.p1.sbet === 0 && (e.f <= 0 || pair.lon12s >= e.f * HALF_TURN)) return 0 + e.a * pair.lam12;
  return 0 + generalDistance(pair, e);
}

/** Along a meridian, or null where the meridian is not the shortest path (the reduced length turns negative). */
function meridianDistance({ p1, p2, clam12 }: Pair, e: Ellipsoid): number | null {
  const sigmas: Sigmas = { ssig1: p1.sbet, csig1: clam12 * p1.cbet, ssig2: p2.sbet, csig2: p2.cbet };
  const sig12 = Math.atan2(
    Math.max(0, sigmas.csig1 * sigmas.ssig2 - sigmas.ssig1 * sigmas.csig2) + 0,
    sigmas.csig1 * sigmas.csig2 + sigmas.ssig1 * sigmas.ssig2,
  );
  const { distance, reduced } = lengths(e.n, sig12, sigmas, p1, p2);
  if (!(sig12 < TOL2 || reduced >= 0)) return null;
  const vanishes = sig12 < 3 * TINY || (sig12 < TOL0 && (distance < 0 || reduced < 0));
  return (vanishes ? 0 : distance) * e.b;
}

/** The azimuth at the first point to start from, or σ12 outright for a short enough line. */
type Start = { sig12: number; dnm: number } | { alp1: SinCos };

function generalDistance(pair: Pair, e: Ellipsoid): number {
  const start = inverseStart(pair, e);
  if ("sig12" in start) return start.sig12 * e.b * start.dnm;
  const solved = solveAzimuth(pair, e, { alp1: start.alp1, below: { sin: TINY, cos: 1 }, above: { sin: TINY, cos: -1 }, count: 0, tripn: false, tripb: false });
  return distanceOnly(solved.eps, solved.sig12, solved.sigmas) * e.b;
}

/** _InverseStart's ω12 and dnm: on a short line, λ12 scaled by the mean dn; otherwise λ12 itself. */
function startOmega({ p1, p2, lam12, slam12, clam12 }: Pair, e: Ellipsoid, shortline: boolean): { somg12: number; comg12: number; dnm: number } {
  if (!shortline) return { somg12: slam12, comg12: clam12, dnm: Number.NaN };
  const sum = (p1.sbet + p2.sbet) ** 2;
  const sbetm2 = sum / (sum + (p1.cbet + p2.cbet) ** 2);
  const dnm = Math.sqrt(1 + e.ep2 * sbetm2);
  const omg12 = lam12 / (e.f1 * dnm);
  return { somg12: Math.sin(omg12), comg12: Math.cos(omg12), dnm };
}

function inverseStart(pair: Pair, e: Ellipsoid): Start {
  const { p1, p2 } = pair;
  const sbet12 = p2.sbet * p1.cbet - p2.cbet * p1.sbet;
  const cbet12 = p2.cbet * p1.cbet + p2.sbet * p1.sbet;
  const sbet12a = p2.sbet * p1.cbet + p2.cbet * p1.sbet;
  const shortline = cbet12 >= 0 && sbet12 < SHORT_LINE && p2.cbet * pair.lam12 < SHORT_LINE;
  const { somg12, comg12, dnm } = startOmega(pair, e, shortline);
  const salp1 = p2.cbet * somg12;
  const calp1 = comg12 >= 0 ? sbet12 + (p2.cbet * p1.sbet * somg12 * somg12) / (1 + comg12) : sbet12a - (p2.cbet * p1.sbet * somg12 * somg12) / (1 - comg12);
  const ssig12 = Math.hypot(salp1, calp1);
  const csig12 = p1.sbet * p2.sbet + p1.cbet * p2.cbet * comg12;
  if (shortline && ssig12 < e.etol2) return { sig12: Math.atan2(ssig12, csig12), dnm };
  const nearlyAntipodal = !(Math.abs(e.n) >= 0.1 || csig12 >= 0 || ssig12 >= ASTROID_REACH * Math.abs(e.n) * Math.PI * p1.cbet * p1.cbet);
  return { alp1: startingAzimuth(nearlyAntipodal ? antipodalStart(pair, e, sbet12a) : { sin: salp1, cos: calp1 }) };
}

const startingAzimuth = ({ sin, cos }: SinCos): SinCos => (sin <= 0 ? { sin: 1, cos: 0 } : normalised(sin, cos));

/** The start for a nearly antipodal pair (f ≥ 0): from the astroid, or straight from x where y is small. */
function antipodalStart({ p1, p2, slam12, clam12 }: Pair, e: Ellipsoid, sbet12a: number): SinCos {
  const lam12x = Math.atan2(-slam12, -clam12);
  const k2 = p1.sbet * p1.sbet * e.ep2;
  const eps = k2 / (2 * (1 + Math.sqrt(1 + k2)) + k2);
  const lamscale = e.f * p1.cbet * a3At(e.a3, eps) * Math.PI;
  const x = lam12x / lamscale;
  const y = sbet12a / (lamscale * p1.cbet);
  if (y > -TOL1 && x > -1 - X_THRESHOLD) {
    const sin = Math.min(1, -x);
    return { sin, cos: -Math.sqrt(1 - sin * sin) };
  }
  const k = astroid(x, y);
  const omg12a = lamscale * ((-x * k) / (1 + k));
  const somg12 = Math.sin(omg12a);
  const comg12 = -Math.cos(omg12a);
  return { sin: p2.cbet * somg12, cos: sbet12a - (p2.cbet * p1.sbet * somg12 * somg12) / (1 - comg12) };
}

/** What _Lambda12 finds for a trial azimuth: the longitude error v, its derivative, and σ along the line. */
interface Trial {
  v: number;
  dv: number;
  sig12: number;
  sigmas: Sigmas;
  eps: number;
}

/** The second point's azimuth cosine, by the identity geodesic.py uses for accuracy near the poles. */
function secondCosine(p1: Parallel, p2: Parallel, calp1: number): number {
  if (p2.cbet === p1.cbet && Math.abs(p2.sbet) === -p1.sbet) return Math.abs(calp1);
  const spread = p1.cbet < -p1.sbet ? (p2.cbet - p1.cbet) * (p1.cbet + p2.cbet) : (p1.sbet - p2.sbet) * (p1.sbet + p2.sbet);
  return Math.sqrt((calp1 * p1.cbet) ** 2 + spread) / p2.cbet;
}

function lambda12({ p1, p2, slam12, clam12 }: Pair, alp1: SinCos, e: Ellipsoid, wantsDerivative: boolean): Trial {
  const calp1 = p1.sbet === 0 && alp1.cos === 0 ? -TINY : alp1.cos;
  const salp0 = alp1.sin * p1.cbet;
  const calp0 = Math.hypot(calp1, alp1.sin * p1.sbet);
  const calp2 = secondCosine(p1, p2, calp1);
  const sig1 = normalised(p1.sbet, calp1 * p1.cbet);
  const sig2 = normalised(p2.sbet, calp2 * p2.cbet);
  const sigmas: Sigmas = { ssig1: sig1.sin, csig1: sig1.cos, ssig2: sig2.sin, csig2: sig2.cos };
  const sig12 = Math.atan2(Math.max(0, sig1.cos * sig2.sin - sig1.sin * sig2.cos) + 0, sig1.cos * sig2.cos + sig1.sin * sig2.sin);
  const k2 = calp0 * calp0 * e.ep2;
  const eps = k2 / (2 * (1 + Math.sqrt(1 + k2)) + k2);
  const v = omegaDifference(p1, p2, salp0, calp1 * p1.cbet, calp2 * p2.cbet, slam12, clam12) + domega(e, eps, salp0, sig12, sigmas);
  if (!wantsDerivative) return { v, dv: Number.NaN, sig12, sigmas, eps };
  const dv = calp2 === 0 ? (-2 * e.f1 * p1.dn) / p1.sbet : reducedOnly(eps, sig12, sigmas, p1, p2) * (e.f1 / (calp2 * p2.cbet));
  return { v, dv, sig12, sigmas, eps };
}

/** η: the spherical longitude ω12 less the target λ12. */
function omegaDifference(p1: Parallel, p2: Parallel, salp0: number, comg1: number, comg2: number, slam12: number, clam12: number): number {
  const somg1 = salp0 * p1.sbet;
  const somg2 = salp0 * p2.sbet;
  const somg12 = Math.max(0, comg1 * somg2 - somg1 * comg2) + 0;
  const comg12 = comg1 * comg2 + somg1 * somg2;
  return Math.atan2(somg12 * clam12 - comg12 * slam12, comg12 * clam12 + somg12 * slam12);
}

/** The ellipsoidal correction to the longitude, −f A3 sin α0 (σ12 + B3). */
function domega(e: Ellipsoid, eps: number, salp0: number, sig12: number, s: Sigmas): number {
  const c3 = c3At(e.c3, eps);
  const b312 = sinCosSeries(true, s.ssig2, s.csig2, c3) - sinCosSeries(true, s.ssig1, s.csig1, c3);
  return -e.f * a3At(e.a3, eps) * salp0 * (sig12 + b312);
}

/** The search's state: the trial azimuth, the bracket either side of it, the count and geodesic.py's two trip flags. */
interface Search {
  alp1: SinCos;
  below: SinCos;
  above: SinCos;
  count: number;
  tripn: boolean;
  tripb: boolean;
}

function solveAzimuth(pair: Pair, e: Ellipsoid, search: Search): Trial {
  const trial = lambda12(pair, search.alp1, e, search.count < NEWTON_ITERATIONS);
  const settled = search.tripb || !(Math.abs(trial.v) >= (search.tripn ? NEWTON_SLACK : 1) * TOL0) || search.count === ALL_ITERATIONS;
  return settled ? trial : solveAzimuth(pair, e, nextSearch(search, trial));
}

/** Narrows the bracket by the sign of v, then takes a Newton step inside it or else bisects. */
function nextSearch(search: Search, { v, dv }: Trial): Search {
  const { alp1, count } = search;
  const late = count > NEWTON_ITERATIONS;
  const above = v > 0 && (late || alp1.cos / alp1.sin > search.above.cos / search.above.sin) ? alp1 : search.above;
  const below = v < 0 && (late || alp1.cos / alp1.sin < search.below.cos / search.below.sin) ? alp1 : search.below;
  const newton = count + 1 < NEWTON_ITERATIONS && dv > 0 ? newtonStep(alp1, -v / dv) : null;
  if (newton) return { alp1: newton, below, above, count: count + 1, tripn: Math.abs(v) <= NEWTON_SETTLED * TOL0, tripb: false };
  const middle = normalised((below.sin + above.sin) / 2, (below.cos + above.cos) / 2);
  const tripb = Math.abs(below.sin - middle.sin) + (below.cos - middle.cos) < TOL0 || Math.abs(middle.sin - above.sin) + (middle.cos - above.cos) < TOL0;
  return { alp1: middle, below, above, count: count + 1, tripn: false, tripb };
}

/** The azimuth turned by dalp1, or null where the step is too large or leaves sin α1 not above 0. */
function newtonStep(alp1: SinCos, dalp1: number): SinCos | null {
  if (!(Math.abs(dalp1) < Math.PI)) return null;
  const nsalp1 = alp1.sin * Math.cos(dalp1) + alp1.cos * Math.sin(dalp1);
  return nsalp1 > 0 ? normalised(nsalp1, alp1.cos * Math.cos(dalp1) - alp1.sin * Math.sin(dalp1)) : null;
}
