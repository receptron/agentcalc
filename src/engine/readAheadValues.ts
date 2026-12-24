/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), so the second calculation takes the first's
 * value and an argument that draws is drawn once. A value is kept in the scope of the call whose reading read it ahead,
 * is taken only there, and is gone once that call ends: a call written alike anywhere else reads its own.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";
import { blankedLiterals } from "./percentOperator";

// `kept` is made on the first value kept: most evaluations keep none.
interface Scope {
  cell: CellCoordinates | undefined;
  written?: string;
  kept?: Map<string, FormulaValue[]>;
}

const scopes: Scope[] = [];

/** `text` as calls are compared: case and spaces aside, and nothing inside a text literal read as a call. */
const comparable = (text: string): string => blankedLiterals(text).replace(/\s+/g, "").toUpperCase();

/** `evaluate`, the call whose arguments are `written`, with the values read ahead while it runs kept until it ends. */
export function withReadAheadScope<T>(cell: CellCoordinates | undefined, written: string | undefined, evaluate: () => T): T {
  scopes.push({ cell, written: written === undefined ? undefined : comparable(written) });
  try {
    return evaluate();
  } finally {
    scopes.pop();
  }
}

/** The key an argument is kept under: the call's name, the argument's place and every argument as written. */
export const readAheadKey = (name: string, args: readonly string[], at: number): string =>
  [name.toUpperCase(), String(at), ...args.map((arg) => arg.trim())].join("\u0000");

/** Whether the scope's call writes `call` once: written twice, a reading of one could not be told from the other's. */
const writesOnce = (scope: Scope, call: string): boolean => scope.written === undefined || scope.written.split(comparable(call)).length - 1 === 1;

/** Keeps `value`, read ahead for the cell being calculated by `call`, in the innermost scope; nothing outside a cell or
 *  a scope, nor where that scope's call writes `call` other than once. */
export function keepReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue, call: string): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || !writesOnce(scope, call)) return;
  const kept = scope.kept ?? new Map<string, FormulaValue[]>();
  scope.kept = kept;
  const queue = kept.get(key);
  if (queue) queue.push(value);
  else kept.set(key, [value]);
}

/** The earliest value kept under `key` in the innermost scope, taken now; undefined when none is. Only there: a scope
 *  inside it is another call's, whose argument written alike (`TRIMRANGE(I,SUM(I)-3)`) is read afresh. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const scope = scopes.at(-1);
  const queue = cell && scope?.cell === cell ? scope.kept?.get(key) : undefined;
  if (!queue || queue.length === 0) return undefined;
  const [value] = queue.splice(0, 1);
  return value === undefined ? undefined : { value };
}
