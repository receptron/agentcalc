/**
 * ZETA, DIGAMMA, POLYGAMMA, BETA, GAMMAINC, BETAINC, EXPINT, EI, LAMBERTW, LEGENDRE, ELLIPK, ELLIPE and
 * HYP2F1: the special functions of scipy.special, real-valued on their real domains. Not Excel or Google
 * Sheets functions. Each answers #NUM! where scipy answers inf or nan (a pole, outside the domain, past
 * a double's range), but POLYGAMMA for 170 < n < 2^53, which answers wherever ψ⁽ⁿ⁾ is a double. The numerics live in the
 * *-math files beside this one.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { numberArg, numericHandler } from "./distribution-args";
import { booleanArg, isLeftOut, optionalNumberArg } from "./table-args";
import { digammaReal, hurwitzZeta, polygamma, riemannZeta } from "./zeta-math";
import { beta } from "./gamma-real-math";
import { incompleteBeta, incompleteGamma } from "./incomplete-gamma-beta-math";
import { exponentialIntegralE1, exponentialIntegralEi } from "./exponential-integral-math";
import { lambertW } from "./lambert-w-math";
import { ellipticE, ellipticK, legendre } from "./legendre-elliptic-math";
import { hypergeometric2F1 } from "./hyp2f1-math";

const CATEGORY = "Mathematical";
const OPTIONAL_AT = 1;
const UPPER_AT = 2;
const PRINCIPAL_BRANCH = 0;

/** A handler over `count` numbers whose rule answers NaN or ±∞ where it has no finite answer: #NUM! there. */
const special = (count: number, rule: (values: number[]) => number): FunctionHandler => numericHandler(count, (values) => finiteOrNum(rule(values)));

/** The first two arguments as numbers, or the first error among them. */
function twoNumbers(args: string[], context: FunctionContext): [number, number] | SpreadsheetError {
  const [first, second] = [numberArg(args, context, 0), numberArg(args, context, 1)];
  if (isSpreadsheetErrorValue(first)) return first;
  return isSpreadsheetErrorValue(second) ? second : [first, second];
}

// ZETA(s, [q])
const zetaHandler: FunctionHandler = (args, context) => {
  if (isLeftOut(args, OPTIONAL_AT)) {
    const s = numberArg(args, context, 0);
    return isSpreadsheetErrorValue(s) ? s : finiteOrNum(riemannZeta(s));
  }
  const values = twoNumbers(args, context);
  return isSpreadsheetErrorValue(values) ? values : finiteOrNum(hurwitzZeta(...values));
};

// GAMMAINC(a, x, [upper])
const gammaincHandler: FunctionHandler = (args, context) => {
  const values = twoNumbers(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  const upper = booleanArg(args, context, UPPER_AT);
  return isSpreadsheetErrorValue(upper) ? upper : finiteOrNum(incompleteGamma(...values, upper));
};

// LAMBERTW(x, [branch])
const lambertwHandler: FunctionHandler = (args, context) => {
  const x = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(x)) return x;
  const branch = optionalNumberArg(args, context, OPTIONAL_AT, PRINCIPAL_BRANCH);
  return isSpreadsheetErrorValue(branch) ? branch : finiteOrNum(lambertW(x, branch));
};

interface SpecialFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
}

const SPECIAL_FUNCTIONS: SpecialFunction[] = [
  {
    name: "ZETA",
    handler: zetaHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Riemann's zeta ζ(s), or Hurwitz's ζ(s, q) = Σ (q + k)^−s when q is given (s > 1), as scipy.special.zeta; #NUM! at s = 1 (not an Excel function)",
    examples: ["ZETA(2)", "ZETA(3, 0.5)"],
  },
  {
    name: "DIGAMMA",
    handler: special(1, ([x = 0]) => digammaReal(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "The digamma function ψ(x) = Γ′(x)/Γ(x), as scipy.special.digamma; #NUM! at 0 and the negative integers (not an Excel function)",
    examples: ["DIGAMMA(1)"],
  },
  {
    name: "POLYGAMMA",
    handler: special(2, ([n = 0, x = 0]) => polygamma(n, x)),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The polygamma function ψ⁽ⁿ⁾(x), the nth derivative of the digamma, as scipy.special.polygamma; #NUM! for a negative or fractional n and at the poles (not an Excel function)",
    examples: ["POLYGAMMA(1, 1)"],
  },
  {
    name: "BETA",
    handler: special(2, ([a = 0, b = 0]) => beta(a, b)),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The beta function B(a, b) = Γ(a)Γ(b)/Γ(a + b), as scipy.special.beta, negative a and b included; #NUM! at a pole (not an Excel function; BETA.DIST is the distribution)",
    examples: ["BETA(2, 3)"],
  },
  {
    name: "GAMMAINC",
    handler: gammaincHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "The regularized incomplete gamma P(a, x), or Q(a, x) = 1 − P(a, x) when upper is TRUE, as scipy.special.gammainc and gammaincc; a ≥ 0, x ≥ 0 (not an Excel function)",
    examples: ["GAMMAINC(2, 1)", "GAMMAINC(2, 1, TRUE)"],
  },
  {
    name: "BETAINC",
    handler: special(3, ([a = 0, b = 0, x = 0]) => incompleteBeta(a, b, x)),
    minArgs: 3,
    maxArgs: 3,
    description: "The regularized incomplete beta I_x(a, b), as scipy.special.betainc; a, b ≥ 0 and 0 ≤ x ≤ 1 (not an Excel function)",
    examples: ["BETAINC(2, 3, 0.4)"],
  },
  {
    name: "EXPINT",
    handler: special(1, ([x = 0]) => exponentialIntegralE1(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "The exponential integral E₁(x) = ∫ₓ^∞ e^−t/t dt for x > 0, as scipy.special.exp1 (not an Excel function)",
    examples: ["EXPINT(1)"],
  },
  {
    name: "EI",
    handler: special(1, ([x = 0]) => exponentialIntegralEi(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "The exponential integral Ei(x), the principal value of ∫ e^t/t dt up to x, for x ≠ 0, as scipy.special.expi (not an Excel function)",
    examples: ["EI(1)"],
  },
  {
    name: "LAMBERTW",
    handler: lambertwHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "The Lambert W function, w with w·e^w = x: branch 0 (the default) for x ≥ −1/e, branch −1 for −1/e ≤ x < 0, real only, as scipy.special.lambertw (not an Excel function)",
    examples: ["LAMBERTW(1)", "LAMBERTW(-0.2, -1)"],
  },
  {
    name: "LEGENDRE",
    handler: special(2, ([n = 0, x = 0]) => legendre(n, x)),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The Legendre polynomial Pₙ(x) for a whole degree n, as scipy.special.eval_legendre (a negative n is −n − 1); #NUM! for a fractional n (not an Excel function)",
    examples: ["LEGENDRE(3, 0.5)"],
  },
  {
    name: "ELLIPK",
    handler: special(1, ([m = 0]) => ellipticK(m)),
    minArgs: 1,
    maxArgs: 1,
    description: "The complete elliptic integral of the first kind K(m) in the parameter m = k² (m < 1), as scipy.special.ellipk (not an Excel function)",
    examples: ["ELLIPK(0.5)"],
  },
  {
    name: "ELLIPE",
    handler: special(1, ([m = 0]) => ellipticE(m)),
    minArgs: 1,
    maxArgs: 1,
    description: "The complete elliptic integral of the second kind E(m) in the parameter m = k² (m ≤ 1), as scipy.special.ellipe (not an Excel function)",
    examples: ["ELLIPE(0.5)"],
  },
  {
    name: "HYP2F1",
    handler: special(4, ([a = 0, b = 0, c = 0, x = 0]) => hypergeometric2F1(a, b, c, x)),
    minArgs: 4,
    maxArgs: 4,
    description:
      "Gauss's hypergeometric function ₂F₁(a, b; c; x) for real x < 1, and at x = 1 when c − a − b > 0, as scipy.special.hyp2f1; any x when a or b is a non-positive integer (not an Excel function)",
    examples: ["HYP2F1(1, 1, 2, 0.5)"],
  },
];

SPECIAL_FUNCTIONS.forEach((entry) => functionRegistry.register({ ...entry, category: CATEGORY }));
