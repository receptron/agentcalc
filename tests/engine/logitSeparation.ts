// Exact checks for the LOGIT tests' generated data, by a route independent of LOGIT's Newton
// fit: determinants by cofactors, and whether the outcomes are separated, where no
// maximum-likelihood fit exists.

/** det by cofactor expansion along the first row. */
export const determinant = (matrix: number[][]): number =>
  matrix.length <= 1
    ? (matrix[0]?.[0] ?? 1)
    : (matrix[0] ?? []).reduce((sum, value, column) => sum + (column % 2 === 0 ? 1 : -1) * value * determinant(minor(matrix, 0, column)), 0);

export const minor = (matrix: number[][], row: number, column: number): number[][] =>
  matrix.filter((_, r) => r !== row).map((cells) => cells.filter((_, c) => c !== column));

/** A w with rowᵀw = 0 for each of the p − 1 rows (of `width` = p values): the cofactors along a missing row. */
const nullDirection = (rows: number[][], width: number): number[] =>
  Array.from({ length: width }, (_value, column) => (column % 2 === 0 ? 1 : -1) * determinant(rows.map((cells) => cells.filter((_, c) => c !== column))));

const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, k) => sum + value * (right[k] ?? 0), 0);

/** Every signed row on one side of w, at least one off it (so w ≠ 0). */
function leansOneWay(rows: number[][], direction: number[]): boolean {
  const off = rows.find((cells) => dot(cells, direction) !== 0);
  const side = off === undefined ? 0 : Math.sign(dot(off, direction));
  return side !== 0 && rows.every((cells) => side * dot(cells, direction) >= 0);
}

/** Whether some `size` of the indices below `count`, in increasing order after `chosen`, pass `test`. */
function someSubset(count: number, size: number, test: (chosen: number[]) => boolean, chosen: number[] = []): boolean {
  if (chosen.length === size) return test(chosen);
  const start = (chosen.at(-1) ?? -1) + 1;
  const room = count - start - (size - chosen.length) + 1;
  return Array.from({ length: Math.max(0, room) }, (_, offset) => start + offset).some((index) => someSubset(count, size, test, [...chosen, index]));
}

/** The design's columns in whole `unit`s; every value must be one, which keeps the arithmetic exact. */
const inUnits = (design: readonly number[][], unit: number): number[][] =>
  design.map((column) =>
    column.map((value) => {
      if (!Number.isInteger(value / unit)) throw new Error(`${String(value)} is not a whole number of ${unit}`);
      return value / unit;
    }),
  );

const greatestDivisor = (left: number, right: number): number => (right === 0 ? Math.abs(left) : greatestDivisor(right, left % right));

/** `vector` divided by the greatest common divisor of its entries, so repeated elimination stays small and exact. */
const reduced = (vector: number[]): number[] => {
  const divisor = vector.reduce(greatestDivisor, 0);
  return divisor === 0 ? vector : vector.map((value) => value / divisor);
};

/** `vector` with each basis vector's pivot entry eliminated, integers throughout. */
const eliminated = (vector: number[], basis: readonly number[][]): number[] =>
  basis.reduce((current, base) => {
    const pivot = base.findIndex((value) => value !== 0);
    return reduced(current.map((value, k) => (base[pivot] ?? 0) * value - (current[pivot] ?? 0) * (base[k] ?? 0)));
  }, vector);

/** The indices of a largest set of linearly independent columns, taken greedily in order. */
function independentColumns(columns: readonly number[][]): number[] {
  const kept = columns.reduce<{ basis: number[][]; indices: number[] }>(
    (state, column, index) => {
      const rest = eliminated(column, state.basis);
      return rest.every((value) => value === 0) ? state : { basis: [...state.basis, rest], indices: [...state.indices, index] };
    },
    { basis: [], indices: [] },
  );
  return kept.indices;
}

/** Whether the design's columns, whole numbers of `unit`, are linearly independent. */
export const isFullRank = (design: readonly number[][], unit: number): boolean => independentColumns(inUnits(design, unit)).length === design.length;

/** Each observation's row over `columns`, negated for an outcome of 0; one copy of each. */
function signedRows(ys: readonly number[], columns: readonly number[][]): number[][] {
  const rows = ys.map((y, row) => columns.map((column) => (y === 1 ? 1 : -1) * (column[row] ?? 0)));
  return [...new Map(rows.map((cells) => [cells.join(","), cells])).values()];
}

/**
 * Whether the outcomes are separated, completely or quasi-completely: some w has (2y − 1)·xᵀw ≥ 0
 * on every row and > 0 on one. Xw depends only on the column space, so a basis of the columns
 * decides it; over a basis those w form a pointed cone, which, when it is not {0}, has an extreme ray
 * fixed by p − 1 independent rows it lies on; so trying every p − 1 rows' null direction, both
 * signs, decides it. Every design value must be a whole number of `unit`, which keeps it exact.
 */
export function isSeparated(ys: readonly number[], design: readonly number[][], unit: number): boolean {
  const columns = inUnits(design, unit);
  const basis = independentColumns(columns).map((index) => columns[index] ?? []);
  const rows = signedRows(ys, basis);
  if (basis.length === 0) return false;
  return someSubset(rows.length, basis.length - 1, (chosen) =>
    leansOneWay(
      rows,
      nullDirection(
        chosen.map((index) => rows[index] ?? []),
        basis.length,
      ),
    ),
  );
}
