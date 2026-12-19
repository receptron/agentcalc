/**
 * ∫p·EXP(u)·SIN(v) and ∫p·EXP(u)·COS(v) for a polynomial p and linear u = a·x + b, v = c·x + d. With k = a + ic,
 * e^u·(cos v + i·sin v) is e^(b + id)·e^(kx), and ∫p·e^(kx) = e^(kx)·Σⱼ (−1)ʲ p⁽ʲ⁾·wʲ⁺¹ for w = 1/k = (a − ic)/(a² + c²)
 * (by parts repeated). With R + iI that sum, ∫p·e^u·cos v = e^u·(R·cos v − I·sin v) and ∫p·e^u·sin v =
 * e^u·(R·sin v + I·cos v). For p = 1 these are e^u·(a·sin v − c·cos v)/(a² + c²) and e^u·(c·sin v + a·cos v)/(a² + c²).
 * Every coefficient is an exact fraction. Pure.
 */

import type { Fraction } from "./rational-math";
import { add, divide, isZero, multiply, negate, ONE, polyAdd, polyDerivative, polyScale, subtract, type RationalPolynomial } from "./rational-polynomial-math";

export type TrigName = "SIN" | "COS";

export interface ExpTrigPolynomials {
  /** a² + c². */
  norm: Fraction;
  /** S(x), the factor of EXP(u)·SIN(v). */
  sine: Fraction[];
  /** C(x), the factor of EXP(u)·COS(v). */
  cosine: Fraction[];
}

interface Complex {
  re: Fraction;
  im: Fraction;
}

const times = (z: Complex, w: Complex): Complex => ({
  re: subtract(multiply(z.re, w.re), multiply(z.im, w.im)),
  im: add(multiply(z.re, w.im), multiply(z.im, w.re)),
});

const nonzeroDerivatives = (p: RationalPolynomial): RationalPolynomial[] => (p.length === 0 ? [] : [p, ...nonzeroDerivatives(polyDerivative(p))]);

/** S and C in ∫p·EXP(u)·trig(v) = EXP(u)·(S·SIN(v) + C·COS(v)), for slopes a of u and c of v; null when both are 0. */
export function expTrigPolynomials(p: RationalPolynomial, a: Fraction, c: Fraction, trig: TrigName): ExpTrigPolynomials | null {
  const norm = add(multiply(a, a), multiply(c, c));
  if (isZero(norm)) return null;
  const w: Complex = { re: divide(a, norm), im: negate(divide(c, norm)) };
  const none: Fraction[] = [];
  const start = { real: none, imaginary: none, power: w };
  const { real, imaginary } = nonzeroDerivatives(p).reduce(({ real: re, imaginary: im, power }, derivative, k) => {
    const sign = k % 2 === 0 ? ONE : negate(ONE);
    return {
      real: polyAdd(re, polyScale(derivative, multiply(sign, power.re))),
      imaginary: polyAdd(im, polyScale(derivative, multiply(sign, power.im))),
      power: times(power, w),
    };
  }, start);
  return trig === "SIN" ? { norm, sine: real, cosine: imaginary } : { norm, sine: polyScale(imaginary, negate(ONE)), cosine: real };
}
