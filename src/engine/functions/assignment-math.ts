/**
 * The linear sum assignment scipy's linear_sum_assignment answers: rows matched to distinct columns at least
 * total cost, every row matched when rows are no more than columns (else every column). An infinite cost
 * forbids its pair. Solved by the shortest augmenting path Hungarian method with row and column potentials.
 * Pure.
 */

/** Row i's column, or undefined for a row left out; undefined as a whole when no assignment is feasible. */
export type Assignment = (number | undefined)[];

interface Potentials {
  costs: readonly (readonly number[])[];
  row: number[];
  column: number[];
  /** The row each column holds, counted from one so that the root column and "no row" can share the zero slot the search starts from. */
  holder: number[];
}

interface Search {
  least: number[];
  previous: number[];
  used: boolean[];
}

const reducedCost = (state: Potentials, row: number, column: number): number =>
  (state.costs[row - 1]?.[column - 1] ?? Infinity) - (state.row[row] ?? 0) - (state.column[column] ?? 0);

/** Relaxes the columns from the row `from` holds; answers the unused column nearest the tree and its distance. */
function relax(state: Potentials, search: Search, from: number): [number, number] {
  const row = state.holder[from] ?? 0;
  let nearest = 0;
  let distance = Infinity;
  state.holder.forEach((_holder, column) => {
    if (column === 0 || search.used[column]) return;
    const cost = reducedCost(state, row, column);
    if (cost < (search.least[column] ?? Infinity)) {
      search.least[column] = cost;
      search.previous[column] = from;
    }
    if ((search.least[column] ?? Infinity) < distance) {
      distance = search.least[column] ?? Infinity;
      nearest = column;
    }
  });
  return [nearest, distance];
}

/** Moves the potentials by `distance`: the tree's rows and columns tightened, the others' distances shortened. */
function shift(state: Potentials, search: Search, distance: number): void {
  state.holder.forEach((holder, column) => {
    if (search.used[column]) {
      state.row[holder] = (state.row[holder] ?? 0) + distance;
      state.column[column] = (state.column[column] ?? 0) - distance;
    } else search.least[column] = (search.least[column] ?? Infinity) - distance;
  });
}

/** Flips the alternating path ending at the free column `end`. */
function flip(state: Potentials, previous: readonly number[], end: number): void {
  let column = end;
  while (column !== 0) {
    const before = previous[column] ?? 0;
    state.holder[column] = state.holder[before] ?? 0;
    column = before;
  }
}

/** Adds row `row` to the assignment along a shortest augmenting path; false when none exists. */
function addRow(state: Potentials, row: number): boolean {
  const width = state.holder.length;
  const search: Search = { least: Array<number>(width).fill(Infinity), previous: Array<number>(width).fill(0), used: Array<boolean>(width).fill(false) };
  state.holder[0] = row;
  let from = 0;
  do {
    search.used[from] = true;
    const [nearest, distance] = relax(state, search, from);
    if (distance === Infinity) return false;
    shift(state, search, distance);
    from = nearest;
  } while ((state.holder[from] ?? 0) !== 0);
  flip(state, search.previous, from);
  return true;
}

/** Each row's column for costs with no more rows than columns; undefined when infeasible. */
function wideAssignment(costs: readonly (readonly number[])[]): number[] | undefined {
  const width = (costs[0]?.length ?? 0) + 1;
  const state: Potentials = { costs, row: Array<number>(costs.length + 1).fill(0), column: Array<number>(width).fill(0), holder: Array<number>(width).fill(0) };
  if (!costs.every((_row, at) => addRow(state, at + 1))) return undefined;
  const columns = costs.map(() => 0);
  state.holder.forEach((holder, column) => {
    if (column > 0 && holder > 0) columns[holder - 1] = column - 1;
  });
  return columns;
}

const transposed = (costs: readonly (readonly number[])[]): number[][] => (costs[0] ?? []).map((_cell, column) => costs.map((row) => row[column] ?? Infinity));

/** The least-cost assignment (greatest with `maximize`) of a non-empty rectangular matrix; undefined when infeasible. */
export function linearSumAssignment(costs: readonly (readonly number[])[], maximize: boolean): Assignment | undefined {
  const signed = costs.map((row) => row.map((cost) => (maximize && Number.isFinite(cost) ? -cost : cost)));
  if (signed.length <= (signed[0]?.length ?? 0)) return wideAssignment(signed);
  const rowOfColumn = wideAssignment(transposed(signed));
  if (rowOfColumn === undefined) return undefined;
  const columns: Assignment = costs.map(() => undefined);
  rowOfColumn.forEach((row, column) => {
    columns[row] = column;
  });
  return columns;
}

/** The total cost of an assignment. */
export const assignmentCost = (costs: readonly (readonly number[])[], columns: Assignment): number =>
  columns.reduce<number>((total, column, row) => (column === undefined ? total : total + (costs[row]?.[column] ?? 0)), 0);
