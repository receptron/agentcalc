/**
 * MPOWER and MEXP: a square matrix to a whole power as numpy.linalg.matrix_power computes it (binary
 * powering, the inverse first for a negative power), and the matrix exponential as scipy.linalg.expm
 * computes it: scaling and squaring with a Padé approximant of degree 3, 5, 7, 9 or 13 chosen from the
 * 1-norm (Higham 2005). Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { solveSystem } from "./linear-algebra-math";
import { finiteOrNum, identity, inverse, isSquare, multiply, NUMPY_VERDICT, type Matrix } from "./matrix-math";
import { timesPowerOfTwo } from "./scaledNumber";

const BINARY = 2;

/** a·b for two square matrices of one size, which multiply cannot refuse. */
const times = (a: Matrix, b: Matrix): Matrix => {
  const product = multiply(a, b);
  return isSpreadsheetErrorValue(product) ? a : product;
};

/** matrix_power's binary powering of n ≥ 1: squares of `a` multiplied in for each set bit, lowest first. */
function binaryPower(a: Matrix, n: number): Matrix {
  const state: { z: Matrix | null; result: Matrix | null; left: number } = { z: null, result: null, left: n };
  while (state.left > 0) {
    state.z = state.z === null ? a : times(state.z, state.z);
    const bit = state.left % BINARY;
    state.left = (state.left - bit) / BINARY;
    if (bit === 1) state.result = state.result === null ? state.z : times(state.result, state.z);
  }
  return state.result ?? a;
}

/** numpy's shortcuts for n of 1, 2 and 3, else binaryPower. */
function positivePower(a: Matrix, n: number): Matrix {
  if (n === 1) return a;
  if (n === 2) return times(a, a);
  return n === 3 ? times(times(a, a), a) : binaryPower(a, n);
}

/** MPOWER: Aⁿ for a whole n; A not square is #VALUE!, n not whole #NUM!, a singular A with n < 0 #NUM!. */
export function matrixPower(a: Matrix, n: number): Matrix | SpreadsheetError {
  if (!isSquare(a)) return VALUE_ERROR;
  if (!Number.isInteger(n)) return NUM_ERROR;
  if (n === 0) return identity(a.length);
  const base = n < 0 ? inverse(a, NUMPY_VERDICT) : a;
  return isSpreadsheetErrorValue(base) ? base : finiteOrNum(positivePower(base, Math.abs(n)));
}

/** One Padé approximant: its degree, the largest 1-norm it serves unscaled (Higham's θₘ), its coefficients bₘ. */
interface Pade {
  degree: number;
  theta: number;
  b: readonly number[];
}

// Higham (2005), "The scaling and squaring method for the matrix exponential revisited", table 2.3 and (2.2).
const PADE: readonly Pade[] = [
  { degree: 3, theta: 1.495585217958292e-2, b: [120, 60, 12, 1] },
  { degree: 5, theta: 2.53939833006323e-1, b: [30240, 15120, 3360, 420, 30, 1] },
  { degree: 7, theta: 9.504178996162932e-1, b: [17297280, 8648640, 1995840, 277200, 25200, 1512, 56, 1] },
  { degree: 9, theta: 2.097847961257068, b: [17643225600, 8821612800, 2075673600, 302702400, 30270240, 2162160, 110880, 3960, 90, 1] },
  {
    degree: 13,
    theta: 5.371920351148152,
    b: [
      Number("64764752532480000"),
      Number("32382376266240000"),
      7771770303897600,
      1187353796428800,
      129060195264000,
      10559470521600,
      670442572800,
      33522128640,
      1323241920,
      40840800,
      960960,
      16380,
      182,
      1,
    ],
  },
];

const LARGEST = PADE.at(-1) ?? { degree: 13, theta: 5.371920351148152, b: [] };

/** The 1-norm: the largest column sum of magnitudes. */
const oneNorm = (a: Matrix): number => Math.max(0, ...(a[0] ?? []).map((_, col) => a.reduce((sum, row) => sum + Math.abs(row[col] ?? 0), 0)));

/** Σ cᵢ·Mᵢ over matrices of one size. */
const combination = (terms: readonly (readonly [number, Matrix])[], size: number): Matrix =>
  identity(size).map((row, i) => row.map((_, j) => terms.reduce((sum, [c, m]) => sum + c * (m[i]?.[j] ?? 0), 0)));

/** The odd part U and the even part V of the degree-m approximant for m ≤ 9, from the even powers I, A², A⁴, …. */
function lowDegreeParts(a: Matrix, { degree, b }: Pade): { u: Matrix; v: Matrix } {
  const size = a.length;
  const square = times(a, a);
  const evens = Array.from({ length: (degree + 1) / 2 }).reduce<Matrix[]>((powers, _, i) => {
    powers.push(i === 0 ? identity(size) : times(powers[i - 1] ?? square, square));
    return powers;
  }, []);
  const odd = combination(
    evens.map((power, i) => [b[2 * i + 1] ?? 0, power]),
    size,
  );
  return {
    u: times(a, odd),
    v: combination(
      evens.map((power, i) => [b[2 * i] ?? 0, power]),
      size,
    ),
  };
}

/** U and V of the degree-13 approximant, in Higham's grouping over A², A⁴ and A⁶. */
function degree13Parts(a: Matrix, b: readonly number[]): { u: Matrix; v: Matrix } {
  const size = a.length;
  const i = identity(size);
  const a2 = times(a, a);
  const a4 = times(a2, a2);
  const a6 = times(a2, a4);
  const at = (index: number): number => b[index] ?? 0;
  const highOdd = times(
    a6,
    combination(
      [
        [at(13), a6],
        [at(11), a4],
        [at(9), a2],
      ],
      size,
    ),
  );
  const u = times(
    a,
    combination(
      [
        [1, highOdd],
        [at(7), a6],
        [at(5), a4],
        [at(3), a2],
        [at(1), i],
      ],
      size,
    ),
  );
  const highEven = times(
    a6,
    combination(
      [
        [at(12), a6],
        [at(10), a4],
        [at(8), a2],
      ],
      size,
    ),
  );
  return {
    u,
    v: combination(
      [
        [1, highEven],
        [at(6), a6],
        [at(4), a4],
        [at(2), a2],
        [at(0), i],
      ],
      size,
    ),
  };
}

/** (V − U)⁻¹·(V + U), the approximant's value; #NUM! when V − U is singular. */
function approximant({ u, v }: { u: Matrix; v: Matrix }): Matrix | SpreadsheetError {
  const size = u.length;
  return solveSystem(
    combination(
      [
        [1, v],
        [-1, u],
      ],
      size,
    ),
    combination(
      [
        [1, v],
        [1, u],
      ],
      size,
    ),
  );
}

const finiteAnswer = (answer: Matrix | SpreadsheetError): Matrix | SpreadsheetError => (isSpreadsheetErrorValue(answer) ? answer : finiteOrNum(answer));

/** MEXP: e^A for a square A; one that is not square is #VALUE!, an answer past the largest number #NUM!. */
export function matrixExponential(a: Matrix): Matrix | SpreadsheetError {
  if (!isSquare(a)) return VALUE_ERROR;
  const norm = oneNorm(a);
  if (!Number.isFinite(norm)) return NUM_ERROR;
  const low = PADE.find((pade) => pade.degree < LARGEST.degree && norm <= pade.theta);
  if (low) return finiteAnswer(approximant(lowDegreeParts(a, low)));
  const squarings = Math.max(0, Math.ceil(Math.log2(norm / LARGEST.theta)));
  const scaled = a.map((row) => row.map((value) => timesPowerOfTwo(value, -squarings)));
  const value = approximant(degree13Parts(scaled, LARGEST.b));
  return isSpreadsheetErrorValue(value) ? value : finiteAnswer(Array.from({ length: squarings }).reduce<Matrix>((m) => times(m, m), value));
}
