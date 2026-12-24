/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), so the second calculation takes the first's
 * value and an argument that draws is drawn once. A value is kept in the scope of the text whose evaluation read it
 * ahead and is gone once that evaluation ends: a later call written alike elsewhere in the formula reads its own.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";

// `kept` is made on the first value kept: most evaluations keep none.
interface Scope {
  cell: CellCoordinates | undefined;
  kept?: Map<string, FormulaValue[]>;
}

const scopes: Scope[] = [];

/** `evaluate`, with the values read ahead while it runs kept until it ends. */
export function withReadAheadScope<T>(cell: CellCoordinates | undefined, evaluate: () => T): T {
  scopes.push({ cell });
  try {
    return evaluate();
  } finally {
    scopes.pop();
  }
}

/** The key an argument is kept under: the call's name, the argument's place and every argument as written. */
export const readAheadKey = (name: string, args: readonly string[], at: number): string =>
  [name.toUpperCase(), String(at), ...args.map((arg) => arg.trim())].join("\u0000");

/** Keeps `value`, read ahead for the cell being calculated, in the innermost scope; nothing outside a cell or a scope. */
export function keepReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell) return;
  const kept = scope.kept ?? new Map<string, FormulaValue[]>();
  scope.kept = kept;
  const queue = kept.get(key);
  if (queue) queue.push(value);
  else kept.set(key, [value]);
}

/** The scopes of the cell being calculated that enclose the evaluation under way, innermost first: a cell another cell's
 *  reading calculates on the way has its own. */
function enclosingScopes(cell: CellCoordinates): Scope[] {
  const outside = scopes.findLastIndex((scope) => scope.cell !== cell);
  return scopes.slice(outside + 1).reverse();
}

/** The earliest value kept under `key` in the innermost enclosing scope holding one, taken now; undefined when none is. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const queue = cell
    ? enclosingScopes(cell)
        .find((scope) => (scope.kept?.get(key)?.length ?? 0) > 0)
        ?.kept?.get(key)
    : undefined;
  if (!queue || queue.length === 0) return undefined;
  const [value] = queue.splice(0, 1);
  return value === undefined ? undefined : { value };
}
