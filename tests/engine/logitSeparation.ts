// Exact checks for the LOGIT tests' generated data, by a route independent of LOGIT's Newton
// fit: determinants by cofactors, and whether the outcomes are separated, where no
// maximum-likelihood fit exists.

/** det by cofactor expansion along the first row. */
export const determinant = (matrix: number[][]): number =>
  matrix.length === 1
    ? (matrix[0]?.[0] ?? 0)
    : (matrix[0] ?? []).reduce((sum, value, column) => sum + (column % 2 === 0 ? 1 : -1) * value * determinant(minor(matrix, 0, column)), 0);

export const minor = (matrix: number[][], row: number, column: number): number[][] =>
  matrix.filter((_, r) => r !== row).map((cells) => cells.filter((_, c) => c !== column));

/** A w with rowᵀw = 0 for each of the p − 1 rows (of p values): the cofactors along a missing row. */
const nullDirection = (rows: number[][]): number[] =>
  (rows[0] ?? []).map((_value, column) => (column % 2 === 0 ? 1 : -1) * determinant(rows.map((cells) => cells.filter((_, c) => c !== column))));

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

/** Each observation's design row in whole `unit`s, negated for an outcome of 0; one copy of each. */
function signedRows(ys: readonly number[], design: readonly number[][], unit: number): number[][] {
  const rows = ys.map((y, row) =>
    design.map((column) => {
      const units = (column[row] ?? 0) / unit;
      if (!Number.isInteger(units)) throw new Error(`${String(column[row])} is not a whole number of ${unit}`);
      return y === 1 ? units : -units;
    }),
  );
  return [...new Map(rows.map((cells) => [cells.join(","), cells])).values()];
}

/**
 * Whether the outcomes are separated, completely or quasi-completely: some w ≠ 0 has
 * (2y − 1)·xᵀw ≥ 0 on every row (and > 0 on one). For a design of full column rank those w form a
 * pointed cone, which, when it is not {0}, has an extreme ray fixed by p − 1 independent rows it
 * lies on; so trying every p − 1 rows' null direction, both signs, decides it. Every design value
 * must be a whole number of `unit`, which keeps the arithmetic exact.
 */
export function isSeparated(ys: readonly number[], design: readonly number[][], unit: number): boolean {
  const rows = signedRows(ys, design, unit);
  return someSubset(rows.length, design.length - 1, (chosen) => leansOneWay(rows, nullDirection(chosen.map((index) => rows[index] ?? []))));
}
