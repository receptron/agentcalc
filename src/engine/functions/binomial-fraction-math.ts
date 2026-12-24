/**
 * ∫p(x)/(a·xⁿ + b) for exact a, b ≠ 0, n ≥ 3 and deg p < n, through the n simple roots of the binomial. With
 * R = |b/a|^(1/n), t = x/R and s = sign(a/b), a·xⁿ + b = b·(s·tⁿ + 1), whose roots are tₖ = e^(iπk/n), k < 2n, k odd
 * for s = 1 and even for s = −1. The residue at x = R·tₖ is Cₖ = −Σⱼ pⱼ·R^(j+1)·e^(iπ(j+1)k/n)/(n·b), so the integral
 * is Σₖ Cₖ·ln(t − tₖ) up to a constant:
 * - a pair tₖ, t̄ₖ (0 < k < n), Cₖ = Aₖ + iBₖ, gives Aₖ·ln qₖ − 2Bₖ·atan((t − cos θₖ)/sin θₖ), qₖ = (t − cos θₖ)² + sin² θₖ;
 * - the real roots' ln|t ∓ 1| are written through ln|a·xⁿ + b| = Σ ln|t − tₖ| + Σ ln qₖ + const, which keeps a lone
 *   real root's log finite where D rounds to no 0: one real root (n odd) as C·(ln|D| − Σ ln qₖ), two (n even, s = −1)
 *   as H·(ln|D| − Σ ln qₖ) + G·ln|(t − 1)/(t + 1)|, H and G the half sum and half difference of C at 1 and at −1.
 * Every number is a sum of exact fractions times R^e and COS or SIN of a rational multiple of π, the angle index reduced
 * exactly, so which roots are real and which terms vanish is decided in integers. Pure.
 */

import type { Fraction } from "./rational-math";
import { add, divide, fraction, isZero, multiply, negate, ONE, type RationalPolynomial } from "./rational-polynomial-math";

/** coefficient·R^rootPower·wave(π·turn/n); wave ONE stands for the factor 1. */
export interface RadicalTerm {
  coefficient: Fraction;
  rootPower: number;
  wave: "COS" | "SIN" | "ONE";
  turn: number;
}

export interface RootPair {
  /** The angle index k of θₖ = πk/n, 0 < k < n. */
  turn: number;
  /** The factor of ln qₖ. */
  log: RadicalTerm[];
  /** The factor of atan((t − cos θₖ)/sin θₖ). */
  atan: RadicalTerm[];
}

export interface BinomialIntegral {
  n: number;
  /** |b/a|, R its n-th root. */
  radicand: Fraction;
  /** The factor of ln|a·xⁿ + b|. */
  logAbs: RadicalTerm[];
  pairs: RootPair[];
  /** The factor of ln|(t − 1)/(t + 1)|, empty but for two real roots. */
  realRatio: RadicalTerm[];
}

const HALF = fraction(1n, 2n);
const MINUS_TWO = fraction(-2n);
const SMALLEST_DEGREE = 3;

/** c·R^e·cos(πm/n) or c·R^e·sin(πm/n), m reduced into [0, n] with the sign it costs; null where it is 0. */
function radical(coefficient: Fraction, rootPower: number, m: number, n: number, wave: "COS" | "SIN"): RadicalTerm | null {
  const turn = ((m % (2 * n)) + 2 * n) % (2 * n);
  const [folded, sign] = turn > n ? [2 * n - turn, wave === "SIN" ? -1 : 1] : [turn, 1];
  const signed = sign < 0 ? negate(coefficient) : coefficient;
  const term = (kind: RadicalTerm["wave"], c: Fraction): RadicalTerm => ({ coefficient: c, rootPower, wave: kind, turn: folded });
  if (wave === "SIN") return folded === 0 || folded === n ? null : 2 * folded === n ? term("ONE", signed) : term("SIN", signed);
  if (2 * folded === n) return null;
  return folded === 0 ? term("ONE", signed) : folded === n ? term("ONE", negate(signed)) : term("COS", signed);
}

interface Binomial {
  b: Fraction;
  n: number;
  radicand: Fraction;
}

/** The real (COS) or imaginary (SIN) part of the residue Cₖ, term by term; Rⁿ, from deg p = n − 1, is |b/a| exactly. */
function residue(p: RationalPolynomial, { b, n, radicand }: Binomial, k: number, wave: "COS" | "SIN"): RadicalTerm[] {
  const scale = negate(divide(ONE, multiply(fraction(BigInt(n)), b)));
  return p.flatMap((pj, j) => {
    const [coefficient, rootPower] = j + 1 === n ? [multiply(multiply(pj, scale), radicand), 0] : [multiply(pj, scale), j + 1];
    const term = isZero(pj) ? null : radical(coefficient, rootPower, (j + 1) * k, n, wave);
    return term === null ? [] : [term];
  });
}

const scaledTerms = (terms: readonly RadicalTerm[], factor: Fraction): RadicalTerm[] =>
  terms.map((term) => ({ ...term, coefficient: multiply(term.coefficient, factor) }));

/** Terms with the same R power, wave and angle added, the zero sums left out. */
function merged(terms: readonly RadicalTerm[]): RadicalTerm[] {
  const sums = new Map<string, RadicalTerm>();
  terms.forEach((term) => {
    const key = `${term.rootPower}:${term.wave}:${term.wave === "ONE" ? 0 : term.turn}`;
    const known = sums.get(key);
    sums.set(key, known === undefined ? term : { ...known, coefficient: add(known.coefficient, term.coefficient) });
  });
  return [...sums.values()].filter(({ coefficient }) => !isZero(coefficient));
}

/** The factor every pair's ln qₖ gives up, and the ln|D| and ln|(t − 1)/(t + 1)| factors, from the real roots' residues. */
function realRootParts(realResidues: readonly RadicalTerm[][]): { logAbs: RadicalTerm[]; realRatio: RadicalTerm[] } {
  const [first = [], second] = realResidues;
  if (second === undefined) return { logAbs: merged(first), realRatio: [] };
  return {
    logAbs: merged(scaledTerms([...first, ...second], HALF)),
    realRatio: merged(scaledTerms([...first, ...scaledTerms(second, negate(ONE))], HALF)),
  };
}

/** ∫p/(a·xⁿ + b) as its LN and ATAN factors; null for n below 3 or deg p ≥ n. */
export function binomialIntegral(p: RationalPolynomial, a: Fraction, b: Fraction, n: number): BinomialIntegral | null {
  if (n < SMALLEST_DEGREE || p.length > n || isZero(a) || isZero(b)) return null;
  const ratio = divide(a, b);
  const parity = ratio.numerator > 0n ? 1 : 0;
  const radicand = ratio.numerator > 0n ? divide(b, a) : negate(divide(b, a));
  const turns = Array.from({ length: n + 1 }, (_, k) => k).filter((k) => k % 2 === parity);
  const binomial: Binomial = { b, n, radicand };
  const realResidues = turns.filter((k) => k === 0 || k === n).map((k) => residue(p, binomial, k, "COS"));
  const { logAbs, realRatio } = realRootParts(realResidues);
  const pairs = turns
    .filter((k) => k > 0 && k < n)
    .map((turn) => ({
      turn,
      log: merged([...residue(p, binomial, turn, "COS"), ...scaledTerms(logAbs, negate(ONE))]),
      atan: merged(scaledTerms(residue(p, binomial, turn, "SIN"), MINUS_TWO)),
    }));
  return { n, radicand, logAbs, pairs, realRatio };
}
