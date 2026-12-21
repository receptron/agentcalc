/**
 * MEIG, MQR, MLU, MSCHUR, MHESS, MPOLAR, MPINV, MLSTSQ, MPOWER, MEXP, MSQRTM and MLOGM: not Excel or Google Sheets
 * functions; they answer what numpy.linalg's eig, qr, pinv, lstsq and matrix_power and scipy.linalg's lu, schur,
 * hessenberg, polar, expm, sqrtm and logm do. A matrix is read as MINVERSE reads one; the rules live in
 * general-eigen-math.ts, factorization-math.ts, real-schur-math.ts, hessenberg-form-math.ts, polar-math.ts,
 * pseudo-inverse-math.ts, matrix-function-math.ts and matrix-root-log-math.ts.
 */

import { fitsInSheet } from "../cellArray";
import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, FormulaValue } from "../types";
import { stackVertically } from "./array-functions-math";
import { complexCell } from "./complex-math";
import type { Complex } from "./complexNumber";
import { luFactorization, qrFactorization } from "./factorization-math";
import { generalEigen, type GeneralEigen } from "./general-eigen-math";
import { hessenbergForm } from "./hessenberg-form-math";
import { choiceArg, nothing, withMatrix } from "./linear-algebra";
import { matrixArg } from "./matrix";
import { isSquare, type Matrix } from "./matrix-math";
import { matrixExponential, matrixPower } from "./matrix-function-math";
import { matrixLogarithm, matrixSquareRoot } from "./matrix-root-log-math";
import { POLAR_SIDES, polarDecomposition, positiveFactorSide, type PolarSide } from "./polar-math";
import { leastSquares, pseudoInverse } from "./pseudo-inverse-math";
import { realSchur } from "./real-schur-math";
import { isLeftOut, numberArg, type Read } from "./table-args";

const EIG_PARTS = ["values", "vectors"] as const;
const QR_PARTS = ["Q", "R"] as const;
const LU_PARTS = ["P", "L", "U"] as const;
const SCHUR_PARTS = ["T", "Z"] as const;
const HESSENBERG_PARTS = ["H", "Q"] as const;
const POLAR_PARTS = ["U", "P"] as const;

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

/** A square matrix's decomposition, the part asked for or both stacked; #NUM! when an entry of it is not finite. */
const squareParts = <P extends string>(
  matrix: Matrix,
  decompose: (square: Matrix) => Record<P, Matrix> | SpreadsheetError,
  part: P | undefined,
): FormulaValue => {
  if (!isSquare(matrix)) return VALUE_ERROR;
  const parts = decompose(matrix);
  if (isSpreadsheetErrorValue(parts)) return parts;
  return Object.values<Matrix>(parts).every((m) => m.flat().every(Number.isFinite)) ? partAnswer(parts, part) : NUM_ERROR;
};

const mschur = withMatrix(
  (args, context) => choiceArg(args, context, 1, SCHUR_PARTS),
  (matrix, part) =>
    squareParts(
      matrix,
      (square) => {
        const schur = realSchur(square);
        return isSpreadsheetErrorValue(schur) ? schur : { T: schur.t, Z: schur.z };
      },
      part,
    ),
);

const mhess = withMatrix(
  (args, context) => choiceArg(args, context, 1, HESSENBERG_PARTS),
  (matrix, part) =>
    squareParts(
      matrix,
      (square) => {
        const { h, q } = hessenbergForm(square);
        return { H: h, Q: q };
      },
      part,
    ),
);

/** MPOLAR's part and side, the first error of the two answering; the side defaults to "right" as scipy's does. */
const polarArgs = (args: string[], context: Parameters<FunctionHandler>[1]): Read<[(typeof POLAR_PARTS)[number] | undefined, PolarSide]> => {
  const part = choiceArg(args, context, 1, POLAR_PARTS);
  if (isSpreadsheetErrorValue(part)) return part;
  const side = choiceArg(args, context, 2, POLAR_SIDES);
  return isSpreadsheetErrorValue(side) ? side : [part, side ?? "right"];
};

/** The rows and columns MPOLAR answers: U is A's size, P is square on `side`, and both stack. */
const polarAnswerSize = (matrix: Matrix, side: PolarSide, part: (typeof POLAR_PARTS)[number] | undefined): [number, number] => {
  const [rows, columns] = [matrix.length, matrix[0]?.length ?? 0];
  const sideP = positiveFactorSide(rows, columns, side);
  if (part === "U") return [rows, columns];
  return part === "P" ? [sideP, sideP] : [rows + sideP, Math.max(columns, sideP)];
};

const mpolar = withMatrix(polarArgs, (matrix, [part, side]): FormulaValue => {
  if (!fitsInSheet(...polarAnswerSize(matrix, side, part))) return NUM_ERROR;
  const polar = polarDecomposition(matrix, side);
  if (isSpreadsheetErrorValue(polar)) return polar;
  if (part === "U") return polar.u;
  const p = polar.p();
  if (isSpreadsheetErrorValue(p)) return p;
  return part === "P" ? p : stackVertically([polar.u, p]);
});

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
    name: "MSCHUR",
    handler: mschur,
    maxArgs: 2,
    description:
      'Returns the real Schur form T above the orthogonal Z with A = Z·T·Zᵀ, T upper triangular but for a standard 2×2 block per complex pair of eigenvalues (unless one underflows when a tiny matrix is scaled back), as scipy.linalg.schur; part "T" or "Z" answers one; spills',
    examples: ["MSCHUR(A1:C3)", 'MSCHUR({0,1;-1,0}, "T")'],
  },
  {
    ...DECOMPOSITION,
    name: "MHESS",
    handler: mhess,
    maxArgs: 2,
    description:
      'Returns the upper Hessenberg form H above the orthogonal Q with A = Q·H·Qᵀ, as scipy.linalg.hessenberg(A, calc_q=True) (LAPACK\'s signs); part "H" or "Q" answers one; spills',
    examples: ["MHESS(A1:D4)", 'MHESS(A1:D4, "H")'],
  },
  {
    ...DECOMPOSITION,
    name: "MPOLAR",
    handler: mpolar,
    maxArgs: 3,
    description:
      'Returns the polar decomposition, U (orthonormal columns, or rows when wider than tall) above the symmetric positive semi-definite P, with A = U·P for side "right" (the default) or A = P·U for "left", as scipy.linalg.polar; part "U" or "P" answers one; spills',
    examples: ["MPOLAR(A1:C3)", 'MPOLAR(A1:C3, "P", "left")'],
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
  {
    ...DECOMPOSITION,
    name: "MSQRTM",
    handler: withMatrix(nothing, matrixSquareRoot),
    maxArgs: 1,
    description:
      "Returns the principal square root of a square matrix, as scipy.linalg.sqrtm where its answer is real; #NUM! for a negative real eigenvalue or a singular matrix; spills",
    examples: ["MSQRTM(A1:C3)", "MSQRTM({4,1;0,9})"],
  },
  {
    ...DECOMPOSITION,
    name: "MLOGM",
    handler: withMatrix(nothing, matrixLogarithm),
    maxArgs: 1,
    description:
      "Returns the principal logarithm of a square matrix, as scipy.linalg.logm where its answer is real; #NUM! for a negative real eigenvalue or a singular matrix; spills",
    examples: ["MLOGM(A1:C3)", "MLOGM({0,-1;1,0})"],
  },
].forEach((definition) => functionRegistry.register(definition));
