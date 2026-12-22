/**
 * scipy's SLSQP stops with status 6 ("Singular matrix C in LSQ subproblem") where a diagonal entry of the linearised
 * equalities' RQ factor is below machine epsilon in absolute size (lsei in slsqp.c). The same test, by Gram–Schmidt
 * from the last row up, as RQ triangularises: each row's part orthogonal to the rows after it. More rows than variables
 * scipy stops before that test (status 2), since rounding can leave a further row a residual past epsilon. Pure.
 */

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);

/** The row with its parts along each orthonormal row taken out. */
const orthogonalPart = (row: readonly number[], basis: readonly number[][]): number[] =>
  basis.reduce<number[]>(
    (rest, unit) => {
      const along = dot(rest, unit);
      return rest.map((value, at) => value - along * (unit[at] ?? 0));
    },
    [...row],
  );

/** Whether there are more rows than variables, or some equality row's part orthogonal to the rows after it has a norm
 *  below machine epsilon (or is not a number), where scipy's subproblem stops. */
export function isEqualitySingular(rows: readonly (readonly number[])[]): boolean {
  if (rows.length > (rows[0]?.length ?? 0)) return true;
  const basis: number[][] = [];
  return [...rows].reverse().some((row) => {
    const rest = orthogonalPart(row, basis);
    const size = Math.sqrt(dot(rest, rest));
    if (!(size >= Number.EPSILON)) return true;
    basis.push(rest.map((value) => value / size));
    return false;
  });
}
