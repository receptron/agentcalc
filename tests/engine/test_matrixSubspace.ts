// MKRON, MCOND, MNULL and MORTH against NumPy and SciPy via tests/tools/generate_matrix_subspace_reference.py.
// Compare projectors when bases can rotate. Check argument errors and cutoffs separately, then use generated
// matrices to check the mixed-product identity, spectral ratios, nullity, orthogonality and range projection.
// Rerun the printed seed with MATRIX_SUBSPACE_SEED=<seed> node --import tsx --test tests/engine/test_matrixSubspace.ts.

import assert from "node:assert/strict";
import { it } from "node:test";
import { transpose, withLeadingPositive } from "../../src/engine/functions/linear-algebra-math.ts";
import { identity, multiply, type Matrix } from "../../src/engine/functions/matrix-math.ts";
import { expectAll, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const TOLERANCE = 1e-9;
const CONDITION_TOLERANCE = 1e-8;
// The generator's SIGN_TIE: singular values closer than this share of the largest are a tie.
const SIGN_TIE = 1e-9;
const SEED = Number(process.env["MATRIX_SUBSPACE_SEED"] ?? Date.now());
const TRIALS = 60;
const MAX_SIDE = 6;
const ORDERS = ["1", "-1", '"inf"', '"-inf"', '"fro"', '"nuc"'];

interface ReferenceCase {
  formula: string;
  expected: Matrix | number | string;
  projector?: Matrix;
  distinct?: boolean;
}

const isMatrix = (value: unknown): value is Matrix =>
  Array.isArray(value) && value.every((row: unknown) => Array.isArray(row) && row.every((cell: unknown) => typeof cell === "number"));

function isCase(value: unknown): value is ReferenceCase {
  if (typeof value !== "object" || value === null || !("formula" in value) || typeof value.formula !== "string" || !("expected" in value)) return false;
  if ("projector" in value && (!isMatrix(value.projector) || !("distinct" in value) || typeof value.distinct !== "boolean")) return false;
  return isMatrix(value.expected) || typeof value.expected === "string" || typeof value.expected === "number";
}

function matrix(value: unknown): Matrix {
  assert.ok(isMatrix(value), JSON.stringify(value));
  return value;
}

const spill = (formula: string): Matrix => matrix(spilledBeside(formula, [[]]));
const product = (a: Matrix, b: Matrix): Matrix => matrix(multiply(a, b));
const projector = (a: Matrix): Matrix => product(a, transpose(a));
const width = (a: Matrix): number => a[0]?.length ?? 0;
const literal = (a: Matrix): string => "{" + a.map((row) => row.join(",")).join(";") + "}";

function close(actual: Matrix, expected: Matrix, label: string, tolerance = TOLERANCE): void {
  assert.deepEqual(
    actual.map((row) => row.length),
    expected.map((row) => row.length),
    label,
  );
  const scale = Math.max(...expected.flat().map(Math.abs)) || 1;
  expected.forEach((row, i) =>
    row.forEach((x, j) => {
      const y = actual[i]?.[j];
      assert.ok(y !== undefined && Math.abs(x - y) <= scale * tolerance, `${label} [${i},${j}] expected ${x}, got ${y}`);
    }),
  );
}

const inputOf = (formula: string): string => formula.slice(formula.indexOf("{"), formula.indexOf("}") + 1);
const singularValues = (formula: string): number[] => spill(`=MSVD(${inputOf(formula)},"values")`)[0] ?? [];
// Values at or below σmax·ε are not resolved: the engine treats them as the implicit zeros of a wide matrix.
const resolvedValues = (values: readonly number[]): number[] => values.filter((value) => value > Number.EPSILON * (values[0] ?? 0));

// The fixture's distinct flag covers only min(m,n) values. A wide matrix
// also has n-m implicit zeros, whose SciPy vectors can rotate freely.
// Check the signed completion independently via full MQR with zero padding,
// keeping every resolved vector, those rcond discards included, before it.
function checkNullCompletion(formula: string, actual: Matrix, target: Matrix): void {
  const v = spill(`=MSVD(${inputOf(formula)},"V")`);
  const rank = actual.length - width(actual);
  const resolved = resolvedValues(singularValues(formula)).length;
  const padded = v.map((row) => [...row.slice(0, resolved), ...Array.from({ length: actual.length - resolved }, () => 0)]);
  const q = spill(`=MQR(${literal(padded)},"Q")`);
  close(actual, transpose(transpose(q).slice(rank).map(withLeadingPositive)), formula);
  close(projector(actual), target, formula);
}

/** The singular value each column of a MORTH or MNULL basis belongs to, an unresolved or implicit one as 0. */
function columnValues(formula: string, basis: Matrix): number[] {
  const resolved = resolvedValues(singularValues(formula));
  const offset = formula.startsWith("=MNULL(") ? basis.length - width(basis) : 0;
  return Array.from({ length: width(basis) }, (_, j) => resolved[offset + j] ?? 0);
}

/** Runs of columns whose singular values tie, as the generator's distinct flag judges a tie. */
const tiedGroups = (values: readonly number[]): number[][] =>
  values.reduce<number[][]>((groups, value, j) => {
    const last = groups.at(-1);
    const start = values[last?.[0] ?? 0] ?? 0;
    if (last !== undefined && Math.abs(value - start) <= SIGN_TIE * (values[0] || 1)) last.push(j);
    else groups.push([j]);
    return groups;
  }, []);

const columnsOf = (a: Matrix, indices: readonly number[]): Matrix => a.map((row) => indices.map((j) => row[j] ?? Number.NaN));

// A basis whose spectrum repeats only in part: each distinct value's vector is checked alone, and only a run of tied
// values, whose vectors can rotate among themselves, by its projector.
function checkByValueGroups(formula: string, actual: Matrix, expected: Matrix): void {
  tiedGroups(columnValues(formula, actual)).forEach((group) => {
    const [mine, theirs] = [columnsOf(actual, group), columnsOf(expected, group)];
    if (group.length === 1) close(mine, theirs, `${formula} column ${group[0]}`);
    else close(projector(mine), projector(theirs), `${formula} columns ${group.join(",")}`);
  });
}

function checkReference({ formula, expected, projector: target, distinct }: ReferenceCase): void {
  if (typeof expected === "string") return assert.equal(formulaValue(formula), expected, formula);
  if (typeof expected === "number") {
    const actual = formulaValue(formula);
    assert.ok(typeof actual === "number" && Math.abs(actual - expected) <= CONDITION_TOLERANCE * Math.abs(expected), formula);
    return;
  }
  if (!width(expected)) return assert.equal(formulaValue(formula), "#CALC!", formula);
  const actual = spill(formula);
  assert.equal(width(actual), width(expected), formula);
  if (target && !distinct) {
    close(projector(actual), target, formula);
    checkByValueGroups(formula, actual, expected);
  } else if (target && formula.startsWith("=MNULL(") && expected.length - formula.split(";").length > 1) checkNullCompletion(formula, actual, target);
  else close(actual, expected, formula);
}

it("matches numpy and scipy reference cases", () => {
  referenceCases("matrix-subspace-reference.json", isCase).forEach(checkReference);
});

it("lays out Kronecker blocks and rejects oversized results and overflow", () => {
  close(
    spill("=MKRON({1,2;3,4},{5;6})"),
    [
      [5, 10],
      [6, 12],
      [15, 20],
      [18, 24],
    ],
    "blocks",
  );
  expectAll([
    ["=MKRON(-2,3)", -6],
    ["=MKRON(SEQUENCE(1025),SEQUENCE(1,1024))", "#NUM!"],
    ["=MKRON(SEQUENCE(1,129),SEQUENCE(1,128))", "#NUM!"],
    ["=MKRON({1,1E308},2)", "#NUM!"],
  ]);
});

it("reads condition orders like MNORM with a spectral default", () => {
  expectAll([
    ["=MCOND({4,0;0,1;0,0})", 4],
    ["=MCOND({4,0,0;0,1,0},2)", 4],
    ["=MCOND({4,0;0,1},-2)", 0.25],
    ['=MCOND({4,0;0,1},"NuC")', 6.25],
    ['=MCOND({4,0;0,1},"INF")', 4],
    ["=MCOND({1,2;2,4})", "#NUM!"],
    ["=MCOND({1,2;2,4},-2)", 0],
    ["=MCOND({1,0;0,0},-2)", 0],
    // A tiny nonzero singular value is kept, not read as zero.
    ["=MCOND({1,0;0,1E-16})", 1e16],
    ["=MCOND({1,0;0,1E-16},-2)", 1e-16],
    ["=MCOND({0,0;0,0},-2)", "#NUM!"],
    ["=MCOND(0,2)", "#NUM!"],
    ["=MCOND(0,-2)", "#NUM!"],
    ["=MCOND({1E308,0;0,0.1})", "#NUM!"],
    ["=MCOND(1,0)", "#VALUE!"],
    ["=MCOND(0,3)", "#VALUE!"],
    ['=MCOND(1,"2")', "#VALUE!"],
    ['=MCOND(1,"bad")', "#VALUE!"],
  ]);
  ORDERS.forEach((order) => {
    assert.equal(formulaValue(`=MCOND({1,2},${order})`), "#VALUE!");
    assert.equal(formulaValue(`=MCOND({1,2;2,4},${order})`), "#NUM!");
  });
});

it("applies the sign rule and excludes singular values exactly on the cutoff", () => {
  close(spill("=MNULL({1,1})"), [[Math.SQRT1_2], [-Math.SQRT1_2]], "first tie");
  close(spill("=MORTH({-3;4})"), [[-0.6], [0.8]], "largest positive");
  close(spill("=MNULL({0,0,0})"), identity(3), "zero");
  // σ₂/σ₁ = 3ε lies between min(2, 5)·ε and max(2, 5)·ε: scipy's default cutoff uses the larger side.
  const wide = "{1,0,0,0,0;0,6.661338147750939E-16,0,0,0}";
  assert.equal(width(spill(`=MORTH(${wide})`)), 1, "default cutoff on the larger side");
  assert.equal(width(spill(`=MNULL(${wide})`)), 4, "default cutoff on the larger side");
  const tall = "{1,0;0,6.661338147750939E-16;0,0;0,0;0,0}";
  assert.equal(width(spill(`=MORTH(${tall})`)), 1, "tall default cutoff on the larger side");
  assert.equal(width(spill(`=MNULL(${tall})`)), 1, "tall default cutoff on the larger side");
  close(spill("=MNULL({4,0;0,1},0.25)"), [[0], [1]], "null");
  close(spill("=MORTH({4,0;0,1},0.25)"), [[1], [0]], "range");
  expectAll([
    ["=MNULL(1)", "#CALC!"],
    ["=MORTH(0)", "#CALC!"],
    ["=MORTH(1,1)", "#CALC!"],
    ["=MNULL(0)", 1],
    ["=MORTH(-1)", 1],
  ]);
});

it("orders signed range vectors by descending singular value", () => {
  close(spill("=MORTH({3,0;0,1})"), identity(2), "diagonal");
  close(spill("=MORTH({0,3;1,0})"), identity(2), "swapped inputs");
  close(
    spill("=MORTH({0,-1;-3,0})"),
    [
      [0, 1],
      [1, 0],
    ],
    "largest first",
  );
});

it("orthonormalizes tiny correlated columns retained by the default cutoff", () => {
  const a = [
    [1, 0, 0],
    [0, 1e-15, 4e-17],
    [0, 0, 1e-15],
  ];
  const q = spill(`=MORTH(${literal(a)})`);
  // The trailing 2×2 shear has singular values hypot(d, h/2) ± h/2.
  const mid = Math.hypot(1e-15, 2e-17);
  const cutoff = Math.max(a.length, width(a)) * Number.EPSILON;
  const rank = [1, mid + 2e-17, mid - 2e-17].filter((value) => value > cutoff).length;
  assert.equal(width(q), rank);
  close(product(transpose(q), q), identity(rank), "Qᵀ·Q", 1e-12);
  if (rank === width(a)) close(product(projector(q), a), a, "Q·Qᵀ·A", 1e-12);
});

it("re-orthonormalizes a wide null basis built from tiny correlated rows", () => {
  const n = spill("=MNULL({1,0,0,0;0,1E-15,0,0;0,4E-17,1E-15,0},1E-14)");
  close(product(transpose(n), n), identity(width(n)), "Nᵀ·N", 1e-12);
});

it("treats unresolved singular values as zero even with rcond 0", () => {
  close(spill("=MORTH({1,0;0,0;0,1E-17},0)"), [[1], [0], [0]], "resolved range");
  const n = spill("=MNULL({1,0,0;0,0,1E-17},0)");
  assert.equal(width(n), 2);
  close(
    projector(n),
    [
      [0, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    "unresolved null space",
  );
  close(spill("=MNULL({1,0;0,1E-16},0)"), [[0], [1]], "below epsilon");
  close(spill("=MNULL({1,0;0,1E-16},1E-18)"), [[0], [1]], "positive rcond below epsilon");
  close(spill("=MORTH({1,0;0,1E-16},1E-18)"), [[1], [0]], "positive rcond below epsilon");
  close(spill(`=MORTH({1,0;0,${Number.EPSILON}},0)`), [[1], [0]], "at epsilon");
  // 3E-16 lies between ε and the default 2ε: rcond 0 keeps it, the default drops it.
  close(spill("=MORTH({1,0;0,3E-16},0)"), identity(2), "kept above epsilon");
  assert.equal(formulaValue("=MNULL({1,0;0,3E-16},0)"), "#CALC!");
  close(spill("=MORTH({1,0;0,3E-16})"), [[1], [0]], "default drops it");
  close(spill("=MNULL({1,0;0,3E-16})"), [[0], [1]], "default null vector");
});

it("keeps conditions and bases invariant at extreme scales", () => {
  for (const x of ["1E308", "1E-308"]) {
    assert.equal(formulaValue(`=MCOND({${x},${x},${x},${x}})`), 1);
    checkReference({ formula: `=MCOND({${x},${x};0,${x}},1)`, expected: 4 });
    close(spill(`=MORTH({${x};${x};${x};${x}})`), [[0.5], [0.5], [0.5], [0.5]], "scaled range");
    close(spill(`=MNULL({${x},${x}})`), [[Math.SQRT1_2], [-Math.SQRT1_2]], "scaled null");
  }
});

it("keeps a subnormal norm-order condition number that numpy can represent", () => {
  ["-1", '"-inf"'].forEach((order) => {
    const value = formulaValue(`=MCOND({1E308,0;0,1E-10},${order})`);
    assert.ok(typeof value === "number" && Math.abs(value - 1e-318) <= 1e-320, `${order}: ${String(value)}`);
  });
  ["=MCOND({1E308,1E-310;0,1E308},1)", "=MCOND({1E308,1E308;0,1E-200},-1)", '=MCOND({1E308,0;1E308,1E-200},"-inf")'].forEach((formula) => {
    const nearOne = formulaValue(formula);
    assert.ok(typeof nearOne === "number" && Math.abs(nearOne - 1) <= TOLERANCE, `${formula}: ${String(nearOne)}`);
  });
});

it("orders resolved null vectors by singular value before the implicit zeros", () => {
  close(
    spill("=MNULL({1,0;0,2},1)"),
    [
      [0, 1],
      [1, 0],
    ],
    "rank zero of a nonzero matrix",
  );
  close(
    spill("=MNULL({10,0,0,0;0,2,0,0;0,0,1,0},0.3)"),
    [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    "two resolved vectors in descending order",
  );
  const n = spill("=MNULL({10,0,0,0;0,0,1,0},0.2)");
  assert.equal(width(n), 3);
  close(
    n.map((row) => [row[0] ?? Number.NaN]),
    [[0], [0], [1], [0]],
    "resolved vector first",
  );
  close(
    projector(n.map((row) => row.slice(1))),
    [
      [0, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 1],
    ],
    "implicit zeros",
  );
});

it("rejects oversized null bases for zero and rank-one inputs", () => {
  // Even the smaller result has 1025 × 1024 cells, exceeding 1,048,576.
  expectAll([
    ["=MNULL(SEQUENCE(1,1025,0,0))", "#NUM!"],
    ["=MNULL(SEQUENCE(1,1025))", "#NUM!"],
  ]);
});

it("recovers the rank-one spaces of a floating-point outer product with rcond 1E-12", () => {
  const x = [0.37281, -0.46153, 0.92714, 0.10327, -0.65239, 0.81876];
  const y = [-0.34751, 0.51928, 0.86231, -0.72043, 0.14985, 0.98261, -0.23496];
  const a = x.map((u) => y.map((v) => u * v));
  const q = spill(`=MORTH(${literal(a)},1E-12)`);
  const n = spill(`=MNULL(${literal(a)},1E-12)`);
  const length = Math.hypot(...x);
  const nullity = y.length - 1;
  close(
    q,
    x.map((u) => [u / length]),
    "normalized left factor",
  );
  assert.equal(n.length, y.length);
  assert.equal(width(n), nullity);
  close(
    product(a, n),
    x.map(() => Array.from({ length: nullity }, () => 0)),
    "A·N",
  );
  close(product(transpose(n), n), identity(nullity), "Nᵀ·N");
});

it("checks counts, blank ranges, text and errors in both arguments", () => {
  ["MKRON", "MCOND", "MNULL", "MORTH"].forEach((name) => {
    const tail = name === "MKRON" ? ",1" : "";
    expectAll([
      [`=${name}(${tail ? "1" : ""})`, "#ERROR!"],
      [`=${name}(1,1,1)`, "#ERROR!"],
      [`=${name}(B1:B2${tail})`, "#VALUE!"],
      [`=${name}({1,"x"}${tail})`, "#VALUE!"],
      [`=${name}({1,#N/A}${tail})`, "#N/A"],
      [`=${name}(1,"x")`, "#VALUE!"],
      [`=${name}(1,1/0)`, "#DIV/0!"],
    ]);
  });
  expectAll([
    ["=MKRON(1,B1:B2)", "#VALUE!"],
    ["=MKRON(1,{1,#N/A})", "#N/A"],
    ["=MNULL(0,-1)", "#NUM!"],
    ["=MORTH(0,-1)", "#NUM!"],
  ]);
});

const randomMatrix = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => random() * 2 - 1));

function checkSpaces(a: Matrix): void {
  const n = spill(`=MNULL(${literal(a)})`);
  const q = spill(`=MORTH(${literal(a)})`);
  const rank = formulaValue(`=MRANK(${literal(a)})`);
  assert.equal(width(q), rank);
  assert.equal(width(n) + width(q), width(a));
  close(
    product(a, n),
    a.map(() => n[0]?.map(() => 0) ?? []),
    "A·N",
  );
  close(product(transpose(n), n), identity(width(n)), "Nᵀ·N");
  close(product(transpose(q), q), identity(width(q)), "Qᵀ·Q");
  close(product(projector(q), a), a, "Q·Qᵀ·A");
}

const kron = (a: Matrix, b: Matrix): Matrix => spill(`=MKRON(${literal(a)},${literal(b)})`);

function checkKron(random: Random, a: Matrix, b: Matrix): void {
  const c = randomMatrix(random, width(a), 2);
  const d = randomMatrix(random, width(b), 1);
  const ab = kron(a, b);
  assert.equal(ab.length, a.length * b.length);
  assert.equal(width(ab), width(a) * width(b));
  close(product(ab, kron(c, d)), kron(product(a, c), product(b, d)), "mixed product");
}

function checkCondition(a: Matrix): void {
  const cond = formulaValue(`=MCOND(${literal(a)})`);
  assert.ok(typeof cond === "number" && cond >= 1);
  const transposed = formulaValue(`=MCOND(${literal(transpose(a))})`);
  const reciprocal = formulaValue(`=MCOND(${literal(a)},-2)`);
  assert.ok(typeof transposed === "number" && Math.abs(transposed / cond - 1) <= CONDITION_TOLERANCE);
  assert.ok(typeof reciprocal === "number" && Math.abs(reciprocal * cond - 1) <= CONDITION_TOLERANCE);
}

it(`matrix identities (MATRIX_SUBSPACE_SEED=${SEED})`, () => {
  forTrials(SEED, TRIALS, (random) => {
    const side = () => 1 + Math.floor(random() * MAX_SIDE);
    const a = randomMatrix(random, side(), side());
    const b = randomMatrix(random, side(), side());
    checkSpaces(a.map((row) => [...row, row[0] ?? 0]));
    checkKron(random, a, b);
    checkCondition(a);
  });
});
