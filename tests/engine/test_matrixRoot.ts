// MSQRTM, MLOGM and MPOLAR against scipy.linalg's sqrtm, logm and polar via tests/tools/generate_matrix_root_reference.py,
// then the identities every answer keeps on generated matrices.
// Rerun the printed seed with MATRIX_ROOT_SEED=<seed> node --import tsx --test tests/engine/test_matrixRoot.ts.

import assert from "node:assert/strict";
import { it } from "node:test";
import { transpose } from "../../src/engine/functions/linear-algebra-math.ts";
import { matrixExponential } from "../../src/engine/functions/matrix-function-math.ts";
import { identity, multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { matrixLogarithm, matrixSquareRoot } from "../../src/engine/functions/matrix-root-log-math.ts";
import { polarDecomposition, POLAR_SIDES } from "../../src/engine/functions/polar-math.ts";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The worst case lies within a few hundred ε of scipy relative to the answer's largest entry; scipy's own logm
// is the less exact of the two there (log of a 1×1 matrix).
const TOLERANCE = 1e-12;
// Squaring a root, exponentiating a logarithm and multiplying the polar factors back add their own rounding,
// growing with the matrix's departure from normality.
// The scipy values quoted in a test are given to nine significant digits.
const SCIPY_DIGITS = 1e-8;
const PROPERTY_TOLERANCE = 1e-9;
const SEED = Number(process.env["MATRIX_ROOT_SEED"] ?? Date.now());
const TRIALS = 40;
const MAX_SIDE = 6;
const NUM = "#NUM!";

interface ReferenceCase {
  formula: string;
  expected: Matrix | typeof NUM;
  unique?: boolean;
}

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.every((row: unknown) => Array.isArray(row) && row.every((cell: unknown) => typeof cell === "number"));

const isCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  "formula" in value &&
  typeof value.formula === "string" &&
  "expected" in value &&
  (value.expected === NUM || isMatrix(value.expected));

function matrix(value: unknown, label = ""): Matrix {
  assert.ok(isMatrix(value), `${label} ${JSON.stringify(value)}`);
  return value;
}

const product = (a: Matrix, b: Matrix): Matrix => matrix(multiply(a, b));
const literal = (a: Matrix): string => "{" + a.map((row) => row.join(",")).join(";") + "}";
const inputOf = (formula: string): Matrix =>
  formula
    .slice(formula.indexOf("{") + 1, formula.indexOf("}"))
    .split(";")
    .map((row) => row.split(",").map(Number));
/** The largest magnitude, 1 for a zero matrix: the scale an answer's error is measured against. */
const largest = (a: Matrix): number => a.flat().reduce((most, value) => Math.max(most, Math.abs(value)), 0) || 1;

function close(actual: Matrix, expected: Matrix, label: string, tolerance: number, scale = largest(expected)): void {
  assert.deepEqual(
    actual.map((row) => row.length),
    expected.map((row) => row.length),
    label,
  );
  expected.forEach((row, i) =>
    row.forEach((x, j) => {
      const y = actual[i]?.[j];
      assert.ok(y !== undefined && Math.abs(x - y) <= scale * tolerance, `${label} [${i},${j}] expected ${x}, got ${y}`);
    }),
  );
}

/** A polar U that is not unique (A without full rank) must still give back A with the unique P. */
/** U's columns orthonormal for a tall or square U, its rows for a wide one. */
function checkOrthonormal(u: Matrix, label: string): void {
  const [rows, columns] = [u.length, u[0]?.length ?? 0];
  const gram = rows >= columns ? product(transpose(u), u) : product(u, transpose(u));
  close(gram, identity(Math.min(rows, columns)), `${label} orthonormal`, PROPERTY_TOLERANCE, 1);
}

/** A polar U that is not unique (A without full rank) must still be orthonormal and give back A with the unique P. */
function checkPolarU(formula: string): void {
  const a = inputOf(formula);
  const u = matrix(spilledBeside(formula, [[]]), formula);
  const p = matrix(spilledBeside(formula.replace('"U"', '"P"'), [[]]), formula);
  const left = formula.includes('"left"');
  checkOrthonormal(u, formula);
  close(left ? product(p, u) : product(u, p), a, `${formula} reassembles`, PROPERTY_TOLERANCE, largest(a));
}

function checkReference({ formula, expected, unique }: ReferenceCase): void {
  if (expected === NUM) assert.equal(formulaValue(formula), NUM, formula);
  else if (unique === false) checkPolarU(formula);
  else close(matrix(spilledBeside(formula, [[]]), formula), expected, formula, TOLERANCE);
}

it("matches scipy's sqrtm, logm and polar, and answers #NUM! where sqrtm or logm is complex or not finite", () => {
  referenceCases("matrix-root-reference.json", isCase).forEach(checkReference);
});

it("answers #NUM! for a matrix MINVERSE refuses as singular, where scipy answers roots, infinities or false logarithms", () => {
  // Rounding moves a singular matrix's zero eigenvalue off 0 in the Schur form: {2,2;2,2}'s logarithm and {1,1;-1,-1}'s
  // root (it has none) come out finite there. {7,7;12,12} and {49,49;-49,-49} are refused by the equilibrated
  // elimination, the second of MINVERSE's tests, and {11,11;15,15} only by getrf's, the first; a summand far away does
  // not hide the nilpotent block.
  const singular = [
    "{0,0;0,0}",
    "{1,2;2,4}",
    "{0,1;0,0}",
    "{2,2;2,2}",
    "{1,1;-1,-1}",
    "{7,7;12,12}",
    "{11,11;15,15}",
    "{49,49;-49,-49}",
    "{1,1,0;-1,-1,0;0,0,1E10}",
    "{0,0,0;0,0,0;0,0,1}",
    "{0,1,1;0,1,1;0,0,0}",
    "{0,1,1;0,2,2;0,0,0}",
    "0",
  ];
  expectAll(singular.flatMap((literal) => [[`=MSQRTM(${literal})`, NUM] as const, [`=MLOGM(${literal})`, NUM] as const]));
});

it("answers the logarithms scipy leaves out or loses from their closed forms", () => {
  // log of a standard pair θ ± μi: ln|λ|·I + (arg λ/μ)·(B − θI); scipy's logm leaves an imaginary residue on the first
  // and loses the diagonal of the second.
  const angle = Math.PI - Math.atan(1e-8);
  close(
    matrix(spilledBeside("=MLOGM({-1,1E-8;-1E-8,-1})", [[]])),
    [
      [0, angle],
      [-angle, 0],
    ],
    "near-axis pair",
    TOLERANCE,
  );
  const [modulus, turn] = [Math.log(Math.SQRT2), Math.PI / 4];
  const unbalanced = matrix(spilledBeside("=MLOGM({1,-1E16;1E-16,1})", [[]]));
  close(
    unbalanced,
    [
      [modulus, -turn * 1e16],
      [turn * 1e-16, modulus],
    ],
    "unbalanced pair",
    TOLERANCE,
  );
  assert.ok(Math.abs((unbalanced[0]?.[0] ?? 0) - modulus) <= TOLERANCE * modulus, "unbalanced pair's diagonal");
  const jordan = matrix(spilledBeside("=MLOGM({2,1E16;0,2})", [[]]));
  [jordan[0]?.[0], jordan[1]?.[1]].forEach((value) => assert.ok(Math.abs((value ?? 0) - Math.LN2) <= TOLERANCE * Math.LN2, `Jordan block's diagonal ${value}`));
  // A pair whose μ is subnormal: arg λ/μ alone would overflow.
  const tiny = matrix(spilledBeside("=MLOGM({1E-310,1E-310;-1E-310,1E-310})", [[]]));
  const tinyModulus = Math.log(1e-310) + Math.LN2 / 2;
  close(
    tiny,
    [
      [tinyModulus, Math.PI / 4],
      [-Math.PI / 4, tinyModulus],
    ],
    "subnormal pair",
    TOLERANCE,
  );
  close(
    matrix(spilledBeside("=MLOGM({1E-300,0;0,1})", [[]])),
    [
      [Math.log(1e-300), 0],
      [0, 0],
    ],
    "tiny diagonal",
    TOLERANCE,
  );
});

it("answers #NUM! for a negative real eigenvalue", () => {
  expectAll([
    ["=MSQRTM(-1)", NUM],
    ["=MLOGM(-1)", NUM],
    ["=MSQRTM({-1,0;0,4})", NUM],
  ]);
});

it("stacks U above P when no part is asked, as VSTACK stacks them", () => {
  const stacked = spilledBeside("=MPOLAR({0,2;-3,0})", [[]]);
  assert.deepEqual(stacked, [
    [0, 1],
    [-1, 0],
    [3, 0],
    [0, 2],
  ]);
  // Left P of a wide matrix is narrower than U, so VSTACK pads it with #N/A.
  assert.deepEqual(
    spilledBeside('=MPOLAR({3,4},,"left")', [[]]).map((row) => row.map(String)),
    [
      ["0.6", "0.8"],
      ["5", "#N/A"],
    ],
  );
});

it("keeps U orthonormal, with resolved signs, where singular values are rounding-level, subnormal or past the largest number", () => {
  // U in the directions of singular values at rounding level of the largest is that of a matrix within rounding of A,
  // so its rotation there can differ from scipy's; it must still be orthonormal and give A back.
  ['=MPOLAR({1,0,0;0,3E-16,1E-16;0,0,3E-16},"U")', '=MPOLAR({1E300,0;0,1.7E-23;0,1E-23},"U")', '=MPOLAR({1E300,0,0;0,1.7E-23,1E-23},"U")'].forEach((formula) =>
    checkOrthonormal(matrix(spilledBeside(formula, [[]]), formula), formula),
  );
  close(
    matrix(spilledBeside('=MPOLAR({1E300,0;0,1.7E-23;0,1E-23},"U")', [[]])),
    [
      [1, 0],
      [0, 1.7 / Math.hypot(1.7, 1)],
      [0, 1 / Math.hypot(1.7, 1)],
    ],
    "subnormal image",
    TOLERANCE,
  );
  assert.deepEqual(matrix(spilledBeside('=MPOLAR({1,0;0,-1E-18},"U")', [[]])), [
    [1, 0],
    [0, -1],
  ]);
  close(matrix(spilledBeside('=MPOLAR({1.4E308;1.4E308},"U")', [[]])), [[Math.SQRT1_2], [Math.SQRT1_2]], "overflowing σ", TOLERANCE);
  // An image entry past the largest number is taken from A shifted down; its direction is all U needs.
  close(
    matrix(spilledBeside('=MPOLAR({1.5E308,1.5E308;1.5E308,1.5E308;1,-1},"U")', [[]])),
    [
      [0.5, 0.5],
      [0.5, 0.5],
      [Math.SQRT1_2, -Math.SQRT1_2],
    ],
    "overflowing image",
    TOLERANCE,
  );
  // P is #NUM! wherever a singular value passes the largest number, as scipy's is infinite, though its shifted Gram
  // product would round to finite entries.
  expectAll([
    ["=MPOLAR({1.4E308;1.4E308})", NUM],
    ['=MPOLAR({1.4E308;1.4E308},"P","left")', NUM],
    ['=MPOLAR({1.4E308;1.4E308},,"left")', NUM],
    ['=MPOLAR({1.4E308,1.4E308},"P")', NUM],
  ]);
});

it("keeps a lower triangular matrix's diagonal, as an upper triangular one's, however wide its range", () => {
  expectAll([["=MSQRTM({1E300,0;1,-1E-200})", NUM]]);
  const root = matrix(spilledBeside("=MSQRTM({1E300,0;1,1E-200})", [[]]));
  const log = matrix(spilledBeside("=MLOGM({1E300,0;1,1E-200})", [[]]));
  [
    [root[0]?.[0], 1e150],
    [root[1]?.[1], 1e-100],
    [log[0]?.[0], Math.log(1e300)],
    [log[1]?.[1], Math.log(1e-200)],
  ].forEach(([value = 0, expected = 0]) => assert.ok(Math.abs(value - expected) <= TOLERANCE * Math.abs(expected), `${value} vs ${expected}`));
});

it("answers a subnormal matrix's root, logarithm and polar factor as its unit-scale twin's, shifted", () => {
  // 5E-324 is 2^-1074, whose root is 2^-537.
  const [smallest, rootOfSmallest] = [5e-324, 2 ** -537];
  const unitRoot = matrix(spilledBeside("=MSQRTM({1,1;-1,1})", [[]]));
  const tinyRoot = matrix(spilledBeside("=MSQRTM({5E-324,5E-324;-5E-324,5E-324})", [[]]));
  close(
    tinyRoot.map((row) => row.map((value) => value / rootOfSmallest)),
    unitRoot,
    "subnormal root",
    TOLERANCE,
  );
  const unitLog = matrix(spilledBeside("=MLOGM({1,1;-1,1})", [[]]));
  close(
    matrix(spilledBeside("=MLOGM({5E-324,5E-324;-5E-324,5E-324})", [[]])),
    unitLog.map((row, i) => row.map((value, j) => value + (i === j ? Math.log(smallest) : 0))),
    "subnormal log",
    TOLERANCE,
  );
  // A subnormal SPD matrix s·B, B = {1,1;1,2}: its root is √s·(B + I)/√5, its log log(B) + ln(s)·I, and P is A itself.
  const b = [
    [1, 1],
    [1, 2],
  ];
  close(
    matrix(spilledBeside("=MSQRTM({5E-324,5E-324;5E-324,1E-323})", [[]])).map((row) => row.map((value) => value / rootOfSmallest)),
    b.map((row, i) => row.map((value, j) => (value + (i === j ? 1 : 0)) / Math.sqrt(5))),
    "subnormal SPD root",
    TOLERANCE,
  );
  close(
    matrix(spilledBeside("=MLOGM({5E-324,5E-324;5E-324,1E-323})", [[]])),
    matrix(spilledBeside("=MLOGM({1,1;1,2})", [[]])).map((row, i) => row.map((value, j) => value + (i === j ? Math.log(smallest) : 0))),
    "subnormal SPD log",
    TOLERANCE,
  );
  ['"right"', '"left"'].forEach((side) =>
    assert.deepEqual(
      matrix(spilledBeside(`=MPOLAR({5E-324,5E-324;5E-324,1E-323},"P",${side})`, [[]])).map((row) => row.map((value) => value / smallest)),
      b,
      side,
    ),
  );
  [
    ['=MPOLAR({5E-324,5E-324;0,5E-324},"U")', '=MPOLAR({1,1;0,1},"U")'],
    ['=MPOLAR({5E-324,0;5E-324,5E-324},"U")', '=MPOLAR({1,0;1,1},"U")'],
  ].forEach(([tiny = "", unit = ""]) => close(matrix(spilledBeside(tiny, [[]])), matrix(spilledBeside(unit, [[]])), tiny, TOLERANCE));
});

it("keeps small logarithms near 1, and a standard pair the Schur iteration would split", () => {
  const nearOne: [string, number][] = [
    ["1-2^-53", 1 - 2 ** -53],
    ["0.999999999999", 0.999999999999],
    ["0.5", 0.5],
    ["1E-300", 1e-300],
  ];
  nearOne.forEach(([formula, value]) => {
    const log = matrix(spilledBeside(`=MLOGM(${formula})`, [[]]))[0]?.[0] ?? 0;
    assert.ok(Math.abs(log - Math.log(value)) <= TOLERANCE * Math.abs(Math.log(value)), `MLOGM(${formula}) = ${log}`);
  });
  // The pair's off-diagonal entries are far below rounding of its diagonal, so the iteration deflates it to -1, -1.
  const root = matrix(spilledBeside("=MSQRTM({-1,1E-150;-1E-150,-1})", [[]]));
  close(
    root,
    [
      [5e-151, 1],
      [-1, 5e-151],
    ],
    "standard pair root",
    TOLERANCE,
  );
  assert.ok(Math.abs((root[0]?.[0] ?? 0) - 5e-151) <= TOLERANCE * 5e-151, "standard pair root's diagonal");
  close(
    matrix(spilledBeside("=MLOGM({-1,1E-150;-1E-150,-1})", [[]])),
    [
      [0, Math.PI],
      [-Math.PI, 0],
    ],
    "standard pair log",
    TOLERANCE,
  );
  // A standard pair followed by a nonzero subdiagonal entry is not yet a Schur form.
  const coupled = [
    [2, 1, 0],
    [-1, 2, 1],
    [0, 1, 2],
  ];
  const coupledRoot = matrix(matrixSquareRoot(coupled), "coupled pair");
  close(product(coupledRoot, coupledRoot), coupled, "coupled pair", PROPERTY_TOLERANCE);
});

it("keeps a pair's root and log finite where α, μ or b/μ is at the edge of the range", () => {
  // A pair near the negative axis whose root's real part is subnormal: the root's off-diagonals come from β·b/μ.
  const nearNegative = [
    [-1, 1.5e-323],
    [-1.5e-323, -1],
  ];
  const nearNegativeRoot = matrix(matrixSquareRoot(nearNegative), "near-negative pair");
  close(product(nearNegativeRoot, nearNegativeRoot), nearNegative, "near-negative pair", PROPERTY_TOLERANCE);
  // A pair near the positive axis whose b/μ overflows while arg λ is tiny: the upper or lower entry stays b.
  const nearPositive: [string, number, number][] = [
    ["=MLOGM({1,1E300;-1E-320,1})", 0, 1],
    ["=MLOGM({1,-1E-320;1E300,1})", 1, 0],
  ];
  nearPositive.forEach(([formula, i, j]) => {
    const value = matrix(spilledBeside(formula, [[]]))[i]?.[j] ?? 0;
    assert.ok(Math.abs(value - 1e300) <= TOLERANCE * 1e300, `${formula}: ${value}`);
  });
  // θ subnormal beside μ = 1: μ/θ overflows, so arg λ/μ must come from the general form.
  close(
    matrix(spilledBeside("=MLOGM({1E-310,1;-1,1E-310})", [[]])),
    [
      [0, Math.PI / 2],
      [-Math.PI / 2, 0],
    ],
    "pair beside the imaginary axis",
    TOLERANCE,
  );
  // A pair whose |λ| rounds to 1: each diagonal is ½·log1p(μ²).
  const nearUnit = matrix(spilledBeside("=MLOGM({1,1E-8;-1E-8,1})", [[]]));
  [nearUnit[0]?.[0], nearUnit[1]?.[1]].forEach((value = 0) => assert.ok(Math.abs(value - 5e-17) <= TOLERANCE * 5e-17, `near-unit diagonal ${value}`));
  // Near I, not a Schur form: log(I + X) = X − X²/2 + …, at the scale of X.
  const symmetric = matrix(spilledBeside("=MLOGM({1,1E-20;1E-20,1})", [[]]));
  const chain = matrix(spilledBeside("=MLOGM({1,1E-20,0;1E-20,1,1E-20;0,1E-20,1})", [[]]));
  [
    [symmetric[0]?.[1], 1e-20],
    [symmetric[1]?.[0], 1e-20],
    [chain[2]?.[0], -5e-41],
  ].forEach(([value = 0, expected = 0]) => assert.ok(Math.abs(value - expected) <= TOLERANCE * Math.abs(expected), `near I ${value}`));
  // A standard pair near I keeps its closed form, where the Padé rule on A − I would round the subnormal entry to 0.
  assert.equal(matrix(spilledBeside("=MLOGM({1,0.125;-5E-324,1})", [[]]))[1]?.[0], -5e-324);
  // X = A − I with a subnormal norm: log(I + X) = X, as X² underflows.
  assert.equal(matrix(spilledBeside("=MLOGM({1,5E-324;0,1})", [[]]))[0]?.[1], 5e-324);
  assert.equal(matrix(spilledBeside("=MLOGM({1,0;5E-324,1})", [[]]))[1]?.[0], 5e-324);
  // A pair far left of the imaginary axis: 2·(|λ| − θ) would overflow, so α comes from μ/(2β).
  const farLeft = [
    [-5e307, 1e307],
    [-1e307, -5e307],
  ];
  const farLeftRoot = matrix(matrixSquareRoot(farLeft), "far-left pair");
  close(product(farLeftRoot, farLeftRoot), farLeft, "far-left pair", PROPERTY_TOLERANCE);
  // A pair whose b/μ overflows while α is normal: (B − θI)/(2α) directly (scipy: α 4.55087698E-6, entry 1.09868933E305).
  const steep: [string, number, number][] = [
    ["=MSQRTM({-1E-10,1E300;-1E-320,-1E-10})", 0, 1],
    ["=MSQRTM({-1E-10,-1E-320;1E300,-1E-10})", 1, 0],
  ];
  steep.forEach(([formula, i, j]) => {
    const root = matrix(spilledBeside(formula, [[]]));
    [
      [root[0]?.[0] ?? 0, 4.55087698e-6],
      [root[i]?.[j] ?? 0, 1.09868933e305],
    ].forEach(([value = 0, expected = 0]) => assert.ok(Math.abs(value - expected) <= SCIPY_DIGITS * expected, `${formula}: ${value}`));
  });
});

it("refuses an answer past the sheet's size before building it, and builds only the part asked for", () => {
  const column = "SEQUENCE(50000)";
  assert.equal(matrix(spilledBeside(`=MPOLAR(${column},"U","left")`, [[]])).length, 50000);
  // A zero column's U is a completed coordinate vector; finding it must not cost rows × rows.
  assert.equal(matrix(spilledBeside(`=MPOLAR(0*${column},"U")`, [[]]))[0]?.[0], 1);
  expectAll([
    [`=MPOLAR(${column},"P","left")`, NUM],
    [`=MPOLAR(${column},,"left")`, NUM],
    [`=MPOLAR(TRANSPOSE(SEQUENCE(20000)),"P")`, NUM],
  ]);
});

it("answers #VALUE! for a matrix that is not square, a part or side it does not have, or text", () => {
  expectAll([
    ["=MSQRTM({1,2,3;4,5,6})", "#VALUE!"],
    ["=MLOGM({1;2})", "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"Q")', "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"U","up")', "#VALUE!"],
    ['=MPOLAR({1,2;3,4},"U",1)', "#VALUE!"],
    ['=MSQRTM({1,"a";3,4})', "#VALUE!"],
  ]);
});

/** A random square matrix with eigenvalues in the right half-plane: shifted, symmetric positive definite, or with
 *  complex pairs, so that both its root and its logarithm are real. */
function randomSquare(random: Random): Matrix {
  const n = 1 + Math.floor(random() * MAX_SIDE);
  const b = Array.from({ length: n }, () => Array.from({ length: n }, () => random() * 2 - 1));
  const kind = pick(random, ["shifted", "gram", "rotation"] as const);
  if (kind === "gram") return product(b, transpose(b)).map((row, i) => row.map((value, j) => value + (i === j ? 1 : 0)));
  if (kind === "shifted") return b.map((row, i) => row.map((value, j) => value + (i === j ? n : 0)));
  return b.map((row, i) => row.map((value, j) => value + (j === i + 1 ? n : j === i - 1 ? -n : j === i ? n : 0)));
}

it("keeps √A·√A = A and e^log(A) = A on generated matrices", () => {
  forTrials(SEED, TRIALS, (random) => {
    const a = randomSquare(random);
    const label = `${literal(a)} (seed ${SEED})`;
    const root = matrix(matrixSquareRoot(a), `sqrt ${label}`);
    close(product(root, root), a, `sqrt ${label}`, PROPERTY_TOLERANCE, largest(a));
    close(matrix(matrixExponential(matrix(matrixLogarithm(a), `log ${label}`)), `exp ${label}`), a, `log ${label}`, PROPERTY_TOLERANCE, largest(a));
  });
});

it("keeps A = U·P or P·U with U's columns or rows orthonormal and P symmetric on generated matrices", () => {
  forTrials(SEED, TRIALS, (random) => {
    const [m, n] = [1 + Math.floor(random() * MAX_SIDE), 1 + Math.floor(random() * MAX_SIDE)];
    const a = Array.from({ length: m }, () => Array.from({ length: n }, () => random() * 2 - 1));
    const side = pick(random, POLAR_SIDES);
    const label = `${literal(a)} ${side} (seed ${SEED})`;
    const polar = polarDecomposition(a, side);
    assert.ok("u" in polar, label);
    const p = matrix(polar.p(), label);
    close(side === "right" ? product(polar.u, p) : product(p, polar.u), a, label, PROPERTY_TOLERANCE, largest(a));
    checkOrthonormal(polar.u, label);
    close(transpose(p), p, `${label} symmetric`, PROPERTY_TOLERANCE);
  });
});
