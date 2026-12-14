/**
 * Register spreadsheet handlers for the pure integer rules matching SymPy's divisors, divisor_sigma,
 * mobius, primepi, primitive_root, jacobi_symbol, crt, discrete_log, fibonacci, lucas and npartitions.
 * DISCRETELOG also finds solutions that SymPy 1.14.0 misses for nonunit bases.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { CALC_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { LARGEST_EXACT_BIGINT, readWhole } from "./exact-integer";
import { wholeHandler, type NumberTheoryFunction } from "./number-theory";
import { allRead, isLeftOut, placedTableArg } from "./table-args";
import { divisors, divisorSigma, mobius } from "./number-theory-divisors-math";
import { fibonacci, lucas, partitions } from "./number-theory-sequences-math";
import { primePi } from "./prime-counting-math";
import { chineseRemainder, jacobiSymbol, NO_SOLUTION, primitiveRoot } from "./congruences-math";
import { discreteLog } from "./discrete-log-math";

const CATEGORY = "Mathematical";

const exactAnswer = (value: bigint | null): number | SpreadsheetError =>
  value === null || value > LARGEST_EXACT_BIGINT || value < -LARGEST_EXACT_BIGINT ? NUM_ERROR : Number(value);

const solution = (value: bigint | null): number | SpreadsheetError => (value === NO_SOLUTION ? NA_ERROR : exactAnswer(value));

const unary = (rule: (n: bigint) => bigint | null): FunctionHandler => wholeHandler(1, ([n = 0n]) => exactAnswer(rule(n)));

const divisorColumn: FunctionHandler = wholeHandler(1, ([n = 0n]) => {
  const values = divisors(n);
  if (!values) return null;
  return values.length === 0 ? CALC_ERROR : values.map((d) => [exactAnswer(d)]);
});

const sigmaHandler: FunctionHandler = (args, context) =>
  wholeHandler(isLeftOut(args, 1) ? 1 : 2, ([n = 0n, k = 1n]) => exactAnswer(divisorSigma(n, k)))(args, context);

const crtHandler: FunctionHandler = (args, context) => {
  if (isLeftOut(args, 0) || isLeftOut(args, 1)) return VALUE_ERROR;
  const cells = (index: number): CellValue[] => placedTableArg(args, context, index).flat();
  const left = cells(0);
  const right = cells(1);
  if (!left.length || left.length !== right.length) return VALUE_ERROR;
  const remainders = allRead(left.map(readWhole));
  if (isSpreadsheetErrorValue(remainders)) return remainders;
  const moduli = allRead(right.map(readWhole));
  if (isSpreadsheetErrorValue(moduli)) return moduli;
  if (moduli.some((m) => m < 1n)) return NUM_ERROR;
  return solution(chineseRemainder(remainders, moduli));
};

const FUNCTIONS: NumberTheoryFunction[] = [
  {
    name: "DIVISORS",
    handler: divisorColumn,
    minArgs: 1,
    maxArgs: 1,
    description: "Positive divisors of |n| in ascending order in a column, as sympy.divisors (not an Excel function)",
    examples: ["DIVISORS(12)"],
    spills: true,
  },
  {
    name: "DIVISORSIGMA",
    handler: sigmaHandler,
    minArgs: 1,
    maxArgs: 2,
    description: "Sum of kth powers of the divisors of n ≥ 1, k ≥ 0 defaulting to 1, as sympy.divisor_sigma (not an Excel function)",
    examples: ["DIVISORSIGMA(12, 2)"],
  },
  {
    name: "MOBIUS",
    handler: unary(mobius),
    minArgs: 1,
    maxArgs: 1,
    description: "Möbius μ(n) for n ≥ 1, as sympy.mobius (not an Excel function)",
    examples: ["MOBIUS(30)"],
  },
  {
    name: "PRIMEPI",
    handler: wholeHandler(1, ([n = 0n]) => primePi(n)),
    minArgs: 1,
    maxArgs: 1,
    description: "Number of primes ≤ n for n up to 10^11, as sympy.primepi (not an Excel function)",
    examples: ["PRIMEPI(100)"],
  },
  {
    name: "PRIMITIVEROOT",
    handler: wholeHandler(1, ([n = 0n]) => solution(primitiveRoot(n))),
    minArgs: 1,
    maxArgs: 1,
    description: "Smallest primitive root modulo n ≥ 2, as sympy.primitive_root (not an Excel function)",
    examples: ["PRIMITIVEROOT(17)"],
  },
  {
    name: "JACOBISYMBOL",
    handler: wholeHandler(2, ([m = 0n, n = 0n]) => exactAnswer(jacobiSymbol(m, n))),
    minArgs: 2,
    maxArgs: 2,
    description: "Jacobi symbol (m/n) for odd positive n, as sympy.jacobi_symbol (not an Excel function)",
    examples: ["JACOBISYMBOL(5, 9)"],
  },
  {
    name: "CRT",
    handler: crtHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Least nonnegative solution for remainders and positive moduli, as sympy.ntheory.modular.crt (not an Excel function)",
    examples: ["CRT({2,3,2}, {3,5,7})"],
  },
  {
    name: "DISCRETELOG",
    handler: wholeHandler(3, ([a = 0n, b = 0n, n = 0n]) => solution(discreteLog(a, b, n))),
    minArgs: 3,
    maxArgs: 3,
    description: "Least x ≥ 0 with b^x ≡ a modulo n ≥ 1, as sympy.ntheory.discrete_log (not an Excel function)",
    examples: ["DISCRETELOG(4, 2, 12)"],
  },
  {
    name: "FIBONACCI",
    handler: unary(fibonacci),
    minArgs: 1,
    maxArgs: 1,
    description: "Fibonacci number F(n) for integer n, as sympy.fibonacci (not an Excel function)",
    examples: ["FIBONACCI(-8)"],
  },
  {
    name: "LUCAS",
    handler: unary(lucas),
    minArgs: 1,
    maxArgs: 1,
    description: "Lucas number L(n) for integer n, as sympy.lucas (not an Excel function)",
    examples: ["LUCAS(10)"],
  },
  {
    name: "PARTITIONS",
    handler: unary(partitions),
    minArgs: 1,
    maxArgs: 1,
    description: "Number of integer partitions of n, as sympy.npartitions (not an Excel function)",
    examples: ["PARTITIONS(20)"],
  },
];

FUNCTIONS.forEach((entry) => functionRegistry.register({ ...entry, category: CATEGORY }));
