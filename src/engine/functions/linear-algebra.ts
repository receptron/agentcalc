/**
 * MSOLVE, MEIGEN, MSVD, MCHOLESKY, MRANK, MTRACE, MNORM, MKRON, MCOND, MNULL and MORTH: not Excel or Google
 * Sheets functions; they answer what numpy.linalg's solve, eigh, svd, cholesky, matrix_rank, trace, norm and
 * cond, numpy's kron and scipy.linalg's null_space and orth do. A matrix is read as MINVERSE reads one (a cell
 * that is not a number #VALUE!, an error cell that error); the rules live in linear-algebra-math.ts,
 * eigen-math.ts, svd-math.ts, matrix-norm-math.ts and matrix-subspace-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import { matrixArg } from "./matrix";
import { NUMPY_VERDICT, type Matrix } from "./matrix-math";
import { cholesky, solveSystem, trace } from "./linear-algebra-math";
import { symmetricEigen, type Eigen } from "./eigen-math";
import { singularValueDecomposition, type Svd } from "./svd-math";
import { conditionNumber, kroneckerProduct, subspaceBasis } from "./matrix-subspace-math";
import { matrixNorm, matrixRank, type NormOrder } from "./matrix-norm-math";
import { isLeftOut, numberArg, type Read } from "./table-args";

const EIGEN_PARTS = ["values", "vectors"] as const;
const SVD_PARTS = ["values", "U", "V"] as const;
const NAMED_ORDERS = new Map<string, NormOrder>([
  ["fro", "fro"],
  ["nuc", "nuc"],
  ["inf", Number.POSITIVE_INFINITY],
  ["-inf", Number.NEGATIVE_INFINITY],
]);

/** The value of the argument at `at`, or undefined when it is left out. */
function optionalValue(args: string[], context: FunctionContext, at: number): ReturnType<FunctionContext["evaluateFormula"]> | undefined {
  return isLeftOut(args, at) ? undefined : context.evaluateFormula(requiredArg(context, args, at));
}

/** One of `choices`, written as text in any case; undefined when left out, #VALUE! for anything else. */
export function choiceArg<T extends string>(args: string[], context: FunctionContext, at: number, choices: readonly T[]): Read<T> | undefined {
  const value = optionalValue(args, context, at);
  if (value === undefined || isSpreadsheetErrorValue(value)) return value;
  const choice = typeof value === "string" ? choices.find((name) => name.toLowerCase() === value.toLowerCase()) : undefined;
  return choice ?? VALUE_ERROR;
}

/** MNORM and MCOND's order: a number, or "fro", "nuc", "inf" or "-inf" in any case; the caller supplies the default. */
function orderArg(args: string[], context: FunctionContext, fallback: NormOrder): Read<NormOrder> {
  const value = optionalValue(args, context, 1);
  if (value === undefined) return fallback;
  if (isSpreadsheetErrorValue(value) || typeof value === "number") return value;
  return (typeof value === "string" ? NAMED_ORDERS.get(value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}

/** A handler reading the matrix, then one more argument (the first error of the two answering), then answering by `rule`. */
export const withMatrix =
  <T>(readExtra: (args: string[], context: FunctionContext) => Read<T>, rule: (matrix: Matrix, extra: T) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const matrix = matrixArg(args, context, 0);
    if (isSpreadsheetErrorValue(matrix)) return matrix;
    const extra = readExtra(args, context);
    return isSpreadsheetErrorValue(extra) ? extra : rule(matrix, extra);
  };

export const nothing = (): undefined => undefined;

const eigenAnswer = (eigen: Eigen, part: (typeof EIGEN_PARTS)[number] | undefined): Matrix => {
  if (part === "values") return [eigen.values];
  return part === "vectors" ? eigen.vectors : [eigen.values, ...eigen.vectors];
};

const svdAnswer = ({ values, u, v }: Svd, part: (typeof SVD_PARTS)[number] | undefined): Matrix => {
  if (part === undefined) return [values, ...u, ...v];
  return { values: [values], U: u, V: v }[part];
};

const meigen = withMatrix(
  (args, context) => choiceArg(args, context, 1, EIGEN_PARTS),
  (matrix, part) => {
    const eigen = symmetricEigen(matrix);
    return isSpreadsheetErrorValue(eigen) ? eigen : eigenAnswer(eigen, part);
  },
);

const msvd = withMatrix(
  (args, context) => choiceArg(args, context, 1, SVD_PARTS),
  (matrix, part) => {
    const svd = singularValueDecomposition(matrix);
    return isSpreadsheetErrorValue(svd) ? svd : svdAnswer(svd, part);
  },
);

const msolve = withMatrix(
  (args, context) => matrixArg(args, context, 1),
  (a, b) => solveSystem(a, b, NUMPY_VERDICT),
);

const toleranceArg = (args: string[], context: FunctionContext): Read<number> | undefined => (isLeftOut(args, 1) ? undefined : numberArg(args, context, 1));

const MATRIX_SPILL = { minArgs: 1, category: "Mathematical", spills: true };
const MATRIX_NUMBER = { minArgs: 1, category: "Mathematical", spills: false };

[
  {
    ...MATRIX_SPILL,
    name: "MSOLVE",
    handler: msolve,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns X with A·X = B for a square A, as numpy.linalg.solve (#NUM! when A is singular); spills",
    examples: ["MSOLVE(A1:C3, E1:E3)"],
  },
  {
    ...MATRIX_SPILL,
    name: "MEIGEN",
    handler: meigen,
    maxArgs: 2,
    description:
      'Returns the eigenvalues of a symmetric matrix ascending in the first row and each unit eigenvector below its value, as numpy.linalg.eigh; part "values" or "vectors" answers one; spills',
    examples: ["MEIGEN(A1:C3)", 'MEIGEN(A1:C3, "values")'],
  },
  {
    ...MATRIX_SPILL,
    name: "MSVD",
    handler: msvd,
    maxArgs: 2,
    description:
      'Returns the singular values descending in the first row, then U, then V (A = U·S·Vᵀ), as numpy.linalg.svd; part "values", "U" or "V" answers one; spills',
    examples: ["MSVD(A1:C4)", 'MSVD(A1:C4, "values")'],
  },
  {
    ...MATRIX_SPILL,
    name: "MCHOLESKY",
    handler: withMatrix(nothing, cholesky),
    maxArgs: 1,
    description: "Returns the lower-triangular L with L·Lᵀ = A for a symmetric positive definite A, as numpy.linalg.cholesky; spills",
    examples: ["MCHOLESKY(A1:C3)"],
  },
  {
    ...MATRIX_NUMBER,
    name: "MRANK",
    handler: withMatrix(toleranceArg, matrixRank),
    maxArgs: 2,
    description: "Returns the rank of a matrix, the count of its singular values above tol, as numpy.linalg.matrix_rank",
    examples: ["MRANK(A1:C4)", "MRANK(A1:C4, 1E-8)"],
  },
  {
    ...MATRIX_NUMBER,
    name: "MTRACE",
    handler: withMatrix(nothing, trace),
    maxArgs: 1,
    description: "Returns the sum of a square matrix's diagonal",
    examples: ["MTRACE(A1:C3)"],
  },
  {
    ...MATRIX_NUMBER,
    name: "MNORM",
    handler: withMatrix((args, context) => orderArg(args, context, "fro"), matrixNorm),
    maxArgs: 2,
    description: 'Returns a matrix or vector norm as numpy.linalg.norm: Frobenius by default; ord 1, -1, 2, -2, "inf", "-inf", "fro" or "nuc"',
    examples: ["MNORM(A1:C3)", "MNORM(A1:A10, 1)", 'MNORM(A1:C3, "nuc")'],
  },
  {
    ...MATRIX_SPILL,
    name: "MKRON",
    handler: withMatrix((args, context) => matrixArg(args, context, 1), kroneckerProduct),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the Kronecker product of two matrices as numpy.kron (not an Excel function)",
    examples: ["MKRON(A1:B2, D1:F3)"],
  },
  {
    ...MATRIX_NUMBER,
    name: "MCOND",
    handler: withMatrix((args, context) => orderArg(args, context, 2), conditionNumber),
    maxArgs: 2,
    description: "Returns the condition number as numpy.linalg.cond, using the 2-norm by default (not an Excel function)",
    examples: ["MCOND(A1:C4)", 'MCOND(A1:C3, "inf")'],
  },
  {
    ...MATRIX_SPILL,
    name: "MNULL",
    handler: withMatrix(toleranceArg, (matrix, rcond) => subspaceBasis(matrix, "null", rcond)),
    maxArgs: 2,
    description: "Returns an orthonormal basis of the null space as scipy.linalg.null_space (not an Excel function)",
    examples: ["MNULL(A1:D3)", "MNULL(A1:D3, 1E-8)"],
  },
  {
    ...MATRIX_SPILL,
    name: "MORTH",
    handler: withMatrix(toleranceArg, (matrix, rcond) => subspaceBasis(matrix, "range", rcond)),
    maxArgs: 2,
    description: "Returns an orthonormal basis of the column space as scipy.linalg.orth (not an Excel function)",
    examples: ["MORTH(A1:C4)", "MORTH(A1:C4, 1E-8)"],
  },
].forEach((definition) => functionRegistry.register(definition));
