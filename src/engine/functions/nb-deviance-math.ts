/**
 * Half the negative binomial's unit deviance, y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ)). With δ = y − μ,
 * u = δ/(μ(1 + αy)), w = δ/(1 + αμ) and v = αw it is exactly y·ln(1 + u) − ln(1 + v)/α, and, with
 * φ(t) = ln(1 + t) − t, w·u − φ(v)/α + y·φ(u): terms that do not cancel while u is at most 1, which covers the means
 * near their counts where the two logarithms nearly cancel. Past that the logarithms are far apart and taken
 * directly. ln(1 + u) and ln(1 + v) away from 0 are logarithms of products of ratios, each used only where every
 * factor and the product are normal doubles; where no such product forms, the logarithms are taken apart, and they
 * are then far apart. ln(1 + v)/α and φ(v)/α go through w while v is finite. Pure.
 */

import { log1pmx } from "./log1pmx";

// Past this u the split's terms grow apart and cancel; ln(1 + u) is then far from u and taken directly.
const SPLIT_UP_TO = 1;
// Below this a ratio 1 + t is taken from its positive factors rather than by adding t to 1.
const NEAR_MINUS_ONE = -0.5;

interface Shares {
  u: number;
  v: number;
  w: number;
  logU: number;
  logV: number;
}

/** ln(1 + α·x) for α, x ≥ 0, from the logs apart where the product passes the doubles. */
const logOnePlusProduct = (alpha: number, x: number): number => (Number.isFinite(alpha * x) ? Math.log1p(alpha * x) : Math.log(alpha) + Math.log(x));

/** x/(1 + α·z); where α·z passes the doubles z is above 1, so x/z/α keeps every digit that matters. */
const overOnePlusProduct = (x: number, alpha: number, z: number): number => (Number.isFinite(alpha * z) ? x / (1 + alpha * z) : x / z / alpha);

const SMALLEST_NORMAL = 2 ** -1022;

const isNormal = (x: number): boolean => x >= SMALLEST_NORMAL && Number.isFinite(x);

/** ln of the first product whose factors and itself are normal doubles, or the logarithms apart where none is. */
const logOf = (products: readonly (readonly number[])[], apart: () => number): number => {
  const formed = products.map((factors) => ({ factors, product: factors.reduce((so, factor) => so * factor, 1) }));
  const normal = formed.find(({ factors, product }) => factors.every(isNormal) && isNormal(product));
  return normal === undefined ? apart() : Math.log(normal.product);
};

const direct = (t: number): boolean => t >= NEAR_MINUS_ONE && Number.isFinite(t);

/** u, v, w and ln(1 + u), ln(1 + v); where t nears −1 or passes the doubles the logarithms are of
 *  1 + u = y(1 + αμ)/(μ(1 + αy)) and 1 + v = (1 + αy)/(1 + αμ), grouped either way into normal ratios. */
function sharesOf(y: number, mean: number, alpha: number): Shares {
  const residual = y - mean;
  const w = overOnePlusProduct(residual, alpha, mean);
  const scaled = (alpha * residual) / (1 + alpha * mean);
  const v = Number.isFinite(scaled) && Number.isFinite(alpha * mean) ? scaled : alpha * w;
  const u = overOnePlusProduct(residual, alpha, y) / mean;
  const [outcomeSide, meanSide] = alpha <= 1 ? [1 + alpha * y, 1 + alpha * mean] : [y + 1 / alpha, mean + 1 / alpha];
  const logV = direct(v) ? Math.log1p(v) : logOf([[outcomeSide / meanSide]], () => logOnePlusProduct(alpha, y) - logOnePlusProduct(alpha, mean));
  const logU = direct(u)
    ? Math.log1p(u)
    : logOf(
        [
          [y / outcomeSide, meanSide / mean],
          [y / mean, meanSide / outcomeSide],
        ],
        () => Math.log(y) - Math.log(mean) - logV,
      );
  return { u, v, w, logU, logV };
}

/** φ(t) = ln(1 + t) − t, by its series near 0 and from ln(1 + t) elsewhere. */
const phi = (t: number, logOnePlus: number): number => (direct(t) && t <= SPLIT_UP_TO ? log1pmx(t) : logOnePlus - t);

/** ln(1 + v)/α and φ(v)/α, as w times ln(1 + v)/v and φ(v)/v while v is finite. */
function overAlpha({ v, w, logV }: Shares, alpha: number): { log: number; phi: number } {
  if (!Number.isFinite(v)) return { log: logV / alpha, phi: logV / alpha - w };
  if (v === 0) return { log: w, phi: 0 };
  return { log: w * (logV / v), phi: w * (phi(v, logV) / v) };
}

/** y·ln(1 + u) − ln(1 + v)/α, with y factored out where its product alone passes the doubles. */
const apartFromLogs = (y: number, logU: number, logVOverAlpha: number): number =>
  Number.isFinite(y * logU) ? y * logU - logVOverAlpha : y * (logU - logVOverAlpha / y);

/** Half the negative binomial's unit deviance at count y ≥ 0, mean μ > 0 and α > 0. */
export function negativeBinomialHalfDeviance(y: number, mean: number, alpha: number): number {
  const shares = sharesOf(y, mean, alpha);
  const divided = overAlpha(shares, alpha);
  if (y === 0) return -divided.log;
  if (!(shares.u <= SPLIT_UP_TO)) return apartFromLogs(y, shares.logU, divided.log);
  return shares.w * shares.u - divided.phi + y * phi(shares.u, shares.logU);
}
