/**
 * jₙ(x) and yₙ(x) for x at least n(n + 1), by their Hankel expansions, which for the spherical functions end
 * after n + 1 terms (DLMF 10.49.1, 10.49.2): with φ = x − nπ/2 and aₖ = (n + k)!/(2ᵏk!(n − k)!),
 * jₙ(x) = (sin φ·P + cos φ·Q)/x and yₙ(x) = (sin φ·Q − cos φ·P)/x, where P = Σ_{k even} (−1)^{k/2}aₖ/xᵏ and
 * Q = Σ_{k odd} (−1)^{(k−1)/2}aₖ/xᵏ. There the terms fall by at least half at each step, and the phase
 * correction Q, about n(n + 1)/(2x), is carried whole rather than lost to rounding step by step. Pure.
 */

const NEGLIGIBLE = 1e-17;
const QUARTER_TURNS = 4;

/** Whether x is large enough beside n for the Hankel expansion: n(n + 1) ≤ x. */
export const hankelApplies = (n: number, x: number): boolean => n * (n + 1) <= x;

/** P and Q: the even and odd terms of Σ aₖ/xᵏ, signed alternately within each. */
function hankelSums(n: number, x: number): { even: number; odd: number } {
  const state = { term: 1, even: 1, odd: 0 };
  for (let k = 0; k < n; k += 1) {
    state.term *= ((n + k + 1) * (n - k)) / (2 * (k + 1) * x);
    const sign = Math.floor((k + 1) / 2) % 2 === 0 ? 1 : -1;
    if ((k + 1) % 2 === 0) state.even += sign * state.term;
    else state.odd += sign * state.term;
    if (Math.abs(state.term) <= NEGLIGIBLE) break;
  }
  return { even: state.even, odd: state.odd };
}

/** sin and cos of x − nπ/2, by turning sin x and cos x a quarter at a time. */
function phase(n: number, x: number): { sin: number; cos: number } {
  const [sin, cos] = [Math.sin(x), Math.cos(x)];
  const turns = [
    { sin, cos },
    { sin: -cos, cos: sin },
    { sin: -sin, cos: -cos },
    { sin: cos, cos: -sin },
  ];
  return turns[n % QUARTER_TURNS] ?? { sin, cos };
}

/** jₙ(x) and yₙ(x) for x > 0 with hankelApplies(n, x). */
export function hankelPair(n: number, x: number): { j: number; y: number } {
  const { even, odd } = hankelSums(n, x);
  const { sin, cos } = phase(n, x);
  return { j: (sin * even + cos * odd) / x, y: (sin * odd - cos * even) / x };
}
