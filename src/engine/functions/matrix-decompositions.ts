/**
 * MEIG, MQR, MLU, MPINV, MLSTSQ, MPOWER and MEXP: not Excel or Google Sheets functions; they answer what
 * numpy.linalg's eig, qr, pinv, lstsq and matrix_power and scipy.linalg's lu and expm do. A matrix is read
 * as MINVERSE reads one; the rules live in general-eigen-math.ts, factorization-math.ts,
 * pseudo-inverse-math.ts and matrix-function-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { stackVertically } from "./array-functions-math";
import { complexCell } from "./complex-math";
import type { Complex } from "./complexNumber";
import { luFactorization, qrFactorization } from "./factorization-math";
import { generalEigen, type GeneralEigen } from "./general-eigen-math";
import { choiceArg, nothing, withMatrix } from "./linear-algebra";
import { matrixArg } from "./matrix";
import { isSquare, type Matrix } from "./matrix-math";
import { matrixExponential, matrixPower } from "./matrix-function-math";
import { leastSquares, pseudoInverse } from "./pseudo-inverse-math";
import { isLeftOut, numberArg, type Read } from "./table-args";

const EIG_PARTS = ["values", "vectors"] as const;
const QR_PARTS = ["Q", "R"] as const;
const LU_PARTS = ["P", "L", "U"] as const;

const cells = (rows: readonly (readonly Complex[])[]): CellArray => rows.map((row) => row.map(complexCell));

const eigAnswer = ({ values, vectors }: GeneralEigen, part: (typeof EIG_PARTS)[number] | undefined): CellArray => {
  if (part === "values") return cells([values]);
  return part === "vectors" ? cells(vectors) : cells([values, ...vectors]);
};

/** The part asked for, or every part stacked as VSTACK stacks them. */
const partAnswer = <P extends string>(parts: Record<P, Matrix>, part: P | undefined): CellArray =>
  part === undefined ? stackVertically(Object.values<Matrix>(parts)) : parts[part];

/** The optional number at `index`, undefined when left out. */
const optionalNumber = (args: string[], context: Parameters<FunctionHandler>[1], index: number): Read<number> | undefined =>
  isLeftOut(args, index) ? undefined : numberArg(args, context, index);

const meig = withMatrix(
  (args, context) => choiceArg(args, context, 1, EIG_PARTS),
  (matrix, part): FormulaValue => {
    if (!isSquare(matrix)) return VALUE_ERROR;
    const eigen = generalEigen(matrix);
    return isSpreadsheetErrorValue(eigen) ? eigen : eigAnswer(eigen, part);
  },
);

const mqr = withMatrix(
  (args, context) => choiceArg(args, context, 1, QR_PARTS),
  (matrix, part) => {
    const { q, r } = qrFactorization(matrix);
    return partAnswer({ Q: q, R: r }, part);
  },
);

const mlu = withMatrix(
  (args, context) => choiceArg(args, context, 1, LU_PARTS),
  (matrix, part) => {
    const { p, l, u } = luFactorization(matrix);
    return partAnswer({ P: p, L: l, U: u }, part);
  },
);

const mpinv = withMatrix(
  (args, context) => optionalNumber(args, context, 1),
  (matrix, rcond) => pseudoInverse(matrix, rcond),
);

// MLSTSQ(A, B, [rcond]): x, then a row holding the rank.
const mlstsq: FunctionHandler = (args, context) => {
  const a = matrixArg(args, context, 0);
  if (isSpreadsheetErrorValue(a)) return a;
  const b = matrixArg(args, context, 1);
  if (isSpreadsheetErrorValue(b)) return b;
  const rcond = optionalNumber(args, context, 2);
  if (isSpreadsheetErrorValue(rcond)) return rcond;
  const solved = leastSquares(a, b, rcond);
  return isSpreadsheetErrorValue(solved) ? solved : stackVertically([solved.x, [[solved.rank]]]);
};

const DECOMPOSITION = { minArgs: 1, category: "Mathematical", spills: true };

[
  {
    ...DECOMPOSITION,
    name: "MEIG",
    handler: meig,
    maxArgs: 2,
    description:
      'Returns the eigenvalues of a square matrix sorted by real then imaginary part in the first row and each unit eigenvector below its value (complex ones as IM text), as numpy.linalg.eig; part "values" or "vectors" answers one; spills',
    examples: ["MEIG(A1:C3)", 'MEIG({0,1;-1,0}, "values")'],
  },
  {
    ...DECOMPOSITION,
    name: "MQR",
    handler: mqr,
    maxArgs: 2,
    description: 'Returns Q above R with A = Q·R, as numpy.linalg.qr (reduced, LAPACK\'s signs); part "Q" or "R" answers one; spills',
    examples: ["MQR(A1:C4)", 'MQR(A1:C4, "R")'],
  },
  {
    ...DECOMPOSITION,
    name: "MLU",
    handler: mlu,
    maxArgs: 2,
    description: 'Returns P, L and U stacked with A = P·L·U by partial pivoting, as scipy.linalg.lu; part "P", "L" or "U" answers one; spills',
    examples: ["MLU(A1:C3)", 'MLU(A1:C3, "L")'],
  },
  {
    ...DECOMPOSITION,
    name: "MPINV",
    handler: mpinv,
    maxArgs: 2,
    description:
      "Returns the Moore–Penrose pseudo-inverse, singular values at or below rcond (1E-15) times the largest taken as zero, as numpy.linalg.pinv; spills",
    examples: ["MPINV(A1:C4)", "MPINV(A1:C4, 1E-10)"],
  },
  {
    ...DECOMPOSITION,
    name: "MLSTSQ",
    handler: mlstsq,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the least-squares x of least norm with A·x ≈ B, then a row holding A's rank, as numpy.linalg.lstsq; spills",
    examples: ["MLSTSQ(A1:C10, E1:E10)", "MLSTSQ(A1:C10, E1:E10, 1E-10)"],
  },
  {
    ...DECOMPOSITION,
    name: "MPOWER",
    handler: withMatrix((args, context) => numberArg(args, context, 1), matrixPower),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns a square matrix to a whole power n (the inverse's for n below 0, the identity for 0), as numpy.linalg.matrix_power; spills",
    examples: ["MPOWER(A1:C3, 5)", "MPOWER(A1:C3, -1)"],
  },
  {
    ...DECOMPOSITION,
    name: "MEXP",
    handler: withMatrix(nothing, matrixExponential),
    maxArgs: 1,
    description: "Returns the matrix exponential e^A of a square matrix, as scipy.linalg.expm; spills",
    examples: ["MEXP(A1:C3)", "MEXP({0,1;-1,0})"],
  },
].forEach((definition) => functionRegistry.register(definition));
