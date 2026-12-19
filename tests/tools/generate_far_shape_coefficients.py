# /// script
# requires-python = ">=3.11"
# dependencies = ["mpmath==1.3.0"]
# ///
"""The coefficients of (ln Γ(½ + b) − ln Γ(½))/b − ln Γ(1 + b)/b = Σ c_k b^(k−1), as double-double pairs.

ln Γ(½ + b) − ln Γ(½) = Σ ψ^(k−1)(½) b^k / k! with ψ^(n)(½) = (−1)^(n+1) n! (2^(n+1) − 1) ζ(n+1), and
ln Γ(1 + b) = −γb + Σ_(k≥2) (−1)^k ζ(k) b^k / k, so c_1 = ψ(½) + γ = −2 ln 2 and c_k = (−1)^k (2^k − 2) ζ(k) / k.
Prints the TypeScript table for src/engine/functions/far-shape-difference-math.ts. Regenerate with:
  uv run tests/tools/generate_far_shape_coefficients.py
"""

import mpmath as mp

TERMS = 28
mp.mp.prec = 400


def coefficient(k):
    return -2 * mp.log(2) if k == 1 else (-1) ** k * (2**k - 2) * mp.zeta(k) / k


def main():
    print("const COEFFICIENTS: readonly DoubleDouble[] = [")
    for k in range(1, TERMS + 1):
        value = coefficient(k)
        hi = float(value)
        print(f"  {{ hi: {hi!r}, lo: {float(value - hi)!r} }},")
    print("];")


if __name__ == "__main__":
    main()
