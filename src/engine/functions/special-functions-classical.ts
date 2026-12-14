/**
 * AIRY, FRESNEL, SICI, SHICHI, DAWSON, ERFINV, ERFCINV, ERFCX, SPHBESSELJ, SPHBESSELY, HERMITE, LAGUERRE,
 * CHEBYSHEVT, CHEBYSHEVU, GEGENBAUER, JACOBIP and GAUSSNODES: more of scipy.special's real special functions,
 * not Excel or Google Sheets functions. Each answers #NUM! where scipy answers inf or nan (a pole, outside
 * the real domain, past a double's range), and a kind written as text picks which of a family's values
 * answers. The numerics live in the *-math files beside this one.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { numberArg, numericHandler } from "./distribution-args";
import { choiceArg } from "./linear-algebra";
import { optionalNumberArg } from "./table-args";
import { airy, type AiryValues } from "./airy-math";
import { fresnel, type FresnelValues } from "./fresnel-math";
import { shichi, sici, type SineCosineValues } from "./sine-cosine-integral-math";
import { dawson, erfcinv, erfcx, erfinv } from "./error-function-extras-math";
import { sphericalJ, sphericalY } from "./spherical-bessel-math";
import { chebyshevT, chebyshevU, gegenbauer, hermite, jacobi, laguerre, MAX_DEGREE } from "./orthogonal-polynomial-math";
import { gaussRule, type GaussFamily } from "./gauss-nodes-math";

const CATEGORY = "Mathematical";
const KIND_AT = 1;
const LAGUERRE_ALPHA_AT = 2;
const GAUSS_ALPHA_AT = 2;
const NO_ALPHA = 0;

/** A handler over `count` numbers whose rule answers NaN or ±∞ where scipy has no finite answer: #NUM! there. */
const special = (count: number, rule: (values: number[]) => number): FunctionHandler => numericHandler(count, (values) => finiteOrNum(rule(values)));

/** A whole order or degree 0 … MAX_DEGREE, or NaN, so the rule answers #NUM!. */
const wholeDegree = (n: number): number => (Number.isInteger(n) && n >= 0 && n <= MAX_DEGREE ? n : Number.NaN);

/** f(x, kind) for a family whose `kinds` name the values `pick` reads off f(x); the first kind when left out. */
function familyHandler<T extends string, V>(kinds: readonly T[], values: (x: number) => V, pick: (value: V, kind: T) => number): FunctionHandler {
  return (args: string[], context: FunctionContext) => {
    const x = numberArg(args, context, 0);
    if (isSpreadsheetErrorValue(x)) return x;
    const kind = choiceArg(args, context, KIND_AT, kinds) ?? kinds[0];
    if (kind === undefined || isSpreadsheetErrorValue(kind)) return kind ?? NUM_ERROR;
    return finiteOrNum(pick(values(x), kind));
  };
}

const AIRY_KINDS = ["Ai", "Aip", "Bi", "Bip"] as const;
const AIRY_FIELD: Readonly<Record<(typeof AIRY_KINDS)[number], keyof AiryValues>> = { Ai: "ai", Aip: "aip", Bi: "bi", Bip: "bip" };
const airyHandler = familyHandler(AIRY_KINDS, airy, (value, kind) => value[AIRY_FIELD[kind]]);
const fresnelHandler = familyHandler(["S", "C"] as const, fresnel, (value: FresnelValues, kind) => (kind === "S" ? value.s : value.c));
const siciHandler = familyHandler(["Si", "Ci"] as const, sici, (value: SineCosineValues, kind) => (kind === "Si" ? value.sine : value.cosine));
const shichiHandler = familyHandler(["Shi", "Chi"] as const, shichi, (value: SineCosineValues, kind) => (kind === "Shi" ? value.sine : value.cosine));

// LAGUERRE(n, x, [alpha])
const laguerreHandler: FunctionHandler = (args, context) => {
  const [n, x] = [numberArg(args, context, 0), numberArg(args, context, 1)];
  if (isSpreadsheetErrorValue(n)) return n;
  if (isSpreadsheetErrorValue(x)) return x;
  const alpha = optionalNumberArg(args, context, LAGUERRE_ALPHA_AT, NO_ALPHA);
  return isSpreadsheetErrorValue(alpha) ? alpha : finiteOrNum(laguerre(n, x, alpha));
};

const GAUSS_FAMILIES: readonly GaussFamily[] = ["legendre", "hermite", "laguerre"];

/** The rule's nodes and weights as rows [node, weight]. */
function gaussRows(family: GaussFamily, n: number, alpha: number): number[][] | SpreadsheetError {
  const rule = gaussRule(family, n, alpha);
  return rule === null ? NUM_ERROR : rule.nodes.map((node, index) => [node, rule.weights[index] ?? 0]);
}

// GAUSSNODES(family, n, [alpha])
const gaussnodesHandler: FunctionHandler = (args, context) => {
  const family = choiceArg(args, context, 0, GAUSS_FAMILIES);
  if (family === undefined || isSpreadsheetErrorValue(family)) return family ?? VALUE_ERROR;
  const n = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(n)) return n;
  const alpha = optionalNumberArg(args, context, GAUSS_ALPHA_AT, NO_ALPHA);
  return isSpreadsheetErrorValue(alpha) ? alpha : gaussRows(family, n, alpha);
};

interface ClassicalFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  spills?: boolean;
}

const CLASSICAL_FUNCTIONS: ClassicalFunction[] = [
  {
    name: "AIRY",
    handler: airyHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'The Airy function Ai(x), or Ai′, Bi or Bi′ with kind "Aip", "Bi" or "Bip", as scipy.special.airy; #NUM! where Bi overflows (not an Excel function)',
    examples: ['AIRY(1.5, "Ai")', 'AIRY(-2, "Bip")'],
  },
  {
    name: "FRESNEL",
    handler: fresnelHandler,
    minArgs: 1,
    maxArgs: 2,
    description: 'The Fresnel integral S(x) = ∫₀ˣ sin(πt²/2) dt, or C(x) with kind "C", as scipy.special.fresnel (not an Excel function)',
    examples: ["FRESNEL(1)", 'FRESNEL(1, "C")'],
  },
  {
    name: "SICI",
    handler: siciHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'The sine integral Si(x), or the cosine integral Ci(x) with kind "Ci" (its real part, Ci(|x|), for x < 0), as scipy.special.sici; Ci(0) is #NUM! (not an Excel function)',
    examples: ["SICI(2)", 'SICI(2, "Ci")'],
  },
  {
    name: "SHICHI",
    handler: shichiHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'The hyperbolic sine integral Shi(x), or the hyperbolic cosine integral Chi(x) with kind "Chi" (Chi(|x|) for x < 0), as scipy.special.shichi; Chi(0) is #NUM! (not an Excel function)',
    examples: ["SHICHI(2)", 'SHICHI(2, "Chi")'],
  },
  {
    name: "DAWSON",
    handler: special(1, ([x = 0]) => dawson(x)),
    minArgs: 1,
    maxArgs: 1,
    description: "Dawson's integral F(x) = e^(−x²)∫₀ˣ e^(t²) dt, as scipy.special.dawsn (not an Excel function)",
    examples: ["DAWSON(1)"],
  },
  {
    name: "ERFINV",
    handler: special(1, ([y = 0]) => erfinv(y)),
    minArgs: 1,
    maxArgs: 1,
    description: "The inverse error function: the x with ERF(x) = y, for −1 < y < 1, as scipy.special.erfinv (not an Excel function)",
    examples: ["ERFINV(0.5)"],
  },
  {
    name: "ERFCINV",
    handler: special(1, ([z = 1]) => erfcinv(z)),
    minArgs: 1,
    maxArgs: 1,
    description: "The inverse complementary error function: the x with ERFC(x) = z, for 0 < z < 2, as scipy.special.erfcinv (not an Excel function)",
    examples: ["ERFCINV(1E-10)"],
  },
  {
    name: "ERFCX",
    handler: special(1, ([x = 0]) => erfcx(x)),
    minArgs: 1,
    maxArgs: 1,
    description:
      "The scaled complementary error function e^(x²)·ERFC(x), as scipy.special.erfcx; #NUM! where it overflows, below about −26.6 (not an Excel function)",
    examples: ["ERFCX(30)"],
  },
  {
    name: "SPHBESSELJ",
    handler: special(2, ([n = 0, x = 0]) => sphericalJ(wholeDegree(n), x)),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The spherical Bessel function of the first kind jₙ(x) of a whole order n from 0 to 1,000,000, as scipy.special.spherical_jn (not an Excel function)",
    examples: ["SPHBESSELJ(2, 1.5)"],
  },
  {
    name: "SPHBESSELY",
    handler: special(2, ([n = 0, x = 0]) => sphericalY(wholeDegree(n), x)),
    minArgs: 2,
    maxArgs: 2,
    description:
      "The spherical Bessel function of the second kind yₙ(x) of a whole order n from 0 to 1,000,000, as scipy.special.spherical_yn; #NUM! at 0 and where it overflows (not an Excel function)",
    examples: ["SPHBESSELY(2, 1.5)"],
  },
  {
    name: "HERMITE",
    handler: special(2, ([n = 0, x = 0]) => hermite(n, x)),
    minArgs: 2,
    maxArgs: 2,
    description: "The physicists' Hermite polynomial Hₙ(x) of a whole degree 0 ≤ n ≤ 1,000,000, as scipy.special.eval_hermite (not an Excel function)",
    examples: ["HERMITE(3, 0.5)"],
  },
  {
    name: "LAGUERRE",
    handler: laguerreHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "The Laguerre polynomial Lₙ(x), or the generalized Lₙ^(α)(x) for −1 < α ≤ 1,000,000, of a whole degree 0 ≤ n ≤ 1,000,000, as scipy.special.eval_laguerre and eval_genlaguerre (not an Excel function)",
    examples: ["LAGUERRE(3, 0.5)", "LAGUERRE(3, 0.5, 1.5)"],
  },
  {
    name: "CHEBYSHEVT",
    handler: special(2, ([n = 0, x = 0]) => chebyshevT(n, x)),
    minArgs: 2,
    maxArgs: 2,
    description: "The Chebyshev polynomial of the first kind Tₙ(x) of a whole degree 0 ≤ n ≤ 1,000,000, as scipy.special.eval_chebyt (not an Excel function)",
    examples: ["CHEBYSHEVT(4, 0.3)"],
  },
  {
    name: "CHEBYSHEVU",
    handler: special(2, ([n = 0, x = 0]) => chebyshevU(n, x)),
    minArgs: 2,
    maxArgs: 2,
    description: "The Chebyshev polynomial of the second kind Uₙ(x) of a whole degree 0 ≤ n ≤ 1,000,000, as scipy.special.eval_chebyu (not an Excel function)",
    examples: ["CHEBYSHEVU(4, 0.3)"],
  },
  {
    name: "GEGENBAUER",
    handler: special(3, ([n = 0, alpha = 0, x = 0]) => gegenbauer(n, alpha, x)),
    minArgs: 3,
    maxArgs: 3,
    description:
      "The Gegenbauer polynomial Cₙ^(α)(x) of a whole degree 0 ≤ n ≤ 1,000,000, −1/2 < α ≤ 1,000,000, as scipy.special.eval_gegenbauer (not an Excel function)",
    examples: ["GEGENBAUER(3, 1.5, 0.4)"],
  },
  {
    name: "JACOBIP",
    handler: special(4, ([n = 0, alpha = 0, beta = 0, x = 0]) => jacobi(n, alpha, beta, x)),
    minArgs: 4,
    maxArgs: 4,
    description:
      "The Jacobi polynomial Pₙ^(α,β)(x) of a whole degree 0 ≤ n ≤ 1,000,000, −1 < α, β ≤ 1,000,000, as scipy.special.eval_jacobi (not an Excel function)",
    examples: ["JACOBIP(3, 0.5, 1.5, 0.2)"],
  },
  {
    name: "GAUSSNODES",
    handler: gaussnodesHandler,
    spills: true,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Spills the n nodes and weights of Gauss quadrature, "legendre" on [−1, 1], "hermite" for e^(−x²) or "laguerre" for x^α·e^(−x) (−1 < α ≤ about 170.6, where Γ(α + 1) stays finite; 0 by default), as scipy.special.roots_legendre, roots_hermite and roots_genlaguerre; n up to 1000 (not an Excel function)',
    examples: ['GAUSSNODES("legendre", 5)', 'GAUSSNODES("laguerre", 4, 0.5)'],
  },
];

CLASSICAL_FUNCTIONS.forEach((entry) => functionRegistry.register({ ...entry, category: CATEGORY }));
