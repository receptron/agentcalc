/**
 * The robust norms RLM fits with, as statsmodels' `robust.norms` defines them: Huber's T (quadratic
 * within t, linear beyond) and Tukey's biweight (redescending, 0 weight beyond c). Each gives ρ, its
 * derivative ψ, ψ' and the IRLS weight ψ(z)/z.
 */

export const NORM_NAMES = ["huber", "bisquare"] as const;
export type NormName = (typeof NORM_NAMES)[number];

/** statsmodels' default constants: `HuberT(t=1.345)` and `TukeyBiweight(c=4.685)`, 95% efficient at the normal. */
export const DEFAULT_TUNING: Record<NormName, number> = { huber: 1.345, bisquare: 4.685 };

export interface RobustNorm {
  rho: (z: number) => number;
  psi: (z: number) => number;
  psiDerivative: (z: number) => number;
  weight: (z: number) => number;
}

const HALF = 0.5;
const BIWEIGHT_RHO_DIVISOR = 6;
const BIWEIGHT_DERIVATIVE_FACTOR = 4;

function huber(t: number): RobustNorm {
  const inside = (z: number): boolean => Math.abs(z) <= t;
  return {
    rho: (z) => (inside(z) ? HALF * z * z : Math.abs(z) * t - HALF * t * t),
    psi: (z) => (inside(z) ? z : t * Math.sign(z)),
    psiDerivative: (z) => (inside(z) ? 1 : 0),
    weight: (z) => (inside(z) ? 1 : t / Math.abs(z)),
  };
}

function biweight(c: number): RobustNorm {
  const inside = (z: number): boolean => Math.abs(z) <= c;
  const share = (z: number): number => 1 - (z / c) ** 2;
  const factor = (c * c) / BIWEIGHT_RHO_DIVISOR;
  return {
    rho: (z) => (inside(z) ? factor * (1 - share(z) ** 3) : factor),
    psi: (z) => (inside(z) ? z * share(z) ** 2 : 0),
    psiDerivative: (z) => (inside(z) ? share(z) ** 2 - ((BIWEIGHT_DERIVATIVE_FACTOR * z * z) / (c * c)) * share(z) : 0),
    weight: (z) => (inside(z) ? share(z) ** 2 : 0),
  };
}

export const normOf = (name: NormName, tuning: number): RobustNorm => (name === "huber" ? huber(tuning) : biweight(tuning));
