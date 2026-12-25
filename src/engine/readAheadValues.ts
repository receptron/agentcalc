/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), so the second calculation takes the first's
 * value and an argument that draws is drawn once. A reader opens a scope around its reading of one argument and its
 * calculation of the same argument, and nothing else. A value is kept only where that argument is the INDEX call itself,
 * so the only call that can take it is that argument's own: any other INDEX evaluated inside is written within it and
 * so cannot be written alike. It is taken once, earliest first, in that scope only, and is gone when the scope ends.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";

/** An evaluation's outcome: its value, or what it threw. */
export type Attempted = { value: FormulaValue } | { thrown: unknown };

// `kept` and `attempts` are made on the first one kept: most readings keep none.
interface Scope {
  cell: CellCoordinates | undefined;
  argument: string;
  kept?: Map<string, FormulaValue[]>;
  attempts?: Map<string, Attempted>;
}

const scopes: Scope[] = [];

/** `text` as an argument and a call are compared: case and spaces aside. */
const comparable = (text: string): string => text.replace(/\s+/g, "").toUpperCase();

/** Opens the scope of a reader's reading and calculation of its argument `argument`; the reader closes it with
 *  `leaveReadAheadArgument` in a `finally`. Entered in place, not through a callback, so a chain of readers across
 *  cells costs no more stack than it did. */
export function enterReadAheadArgument(cell: CellCoordinates | undefined, argument: string): void {
  scopes.push({ cell, argument: comparable(argument) });
}

/** Closes the innermost scope, with the values kept in it. */
export function leaveReadAheadArgument(): void {
  scopes.pop();
}

/** The key an argument is kept under: the call's name, the argument's place and every argument as written. */
export const readAheadKey = (name: string, args: readonly string[], at: number): string =>
  [name.toUpperCase(), String(at), ...args.map((arg) => arg.trim())].join("\u0000");

/** Keeps `value`, read ahead for the cell being calculated by `call`, in the innermost scope when its argument is `call`. */
export function keepReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue, call: string): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || scope.argument !== comparable(call)) return;
  const kept = scope.kept ?? new Map<string, FormulaValue[]>();
  scope.kept = kept;
  const queue = kept.get(key);
  if (queue) queue.push(value);
  else kept.set(key, [value]);
}

/** Whether the innermost scope, the cell being calculated's, keeps any value: most calculations never look further. */
export function keepsReadAhead(cell: CellCoordinates | undefined): boolean {
  const scope = scopes.at(-1);
  return cell !== undefined && scope?.cell === cell && scope.kept !== undefined && [...scope.kept.values()].some((queue) => queue.length > 0);
}

/** Whether the innermost scope keeps any value and is the reading of `call` itself: only that call's own calculation takes
 *  what was kept for it. */
export function readsAheadFor(cell: CellCoordinates | undefined, call: string): boolean {
  return keepsReadAhead(cell) && scopes.at(-1)?.argument === comparable(call);
}

/** The earliest value kept under `key` in the innermost scope, the cell being calculated's, taken now; else undefined. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const scope = scopes.at(-1);
  const queue = cell && scope?.cell === cell ? scope.kept?.get(key) : undefined;
  if (!queue || queue.length === 0) return undefined;
  const [value] = queue.splice(0, 1);
  return value === undefined ? undefined : { value };
}

/** Keeps `attempted`, an evaluation read ahead for the cell being calculated by `call`, under `key` in the innermost scope
 *  when its argument is `call`: one per key, as a call written alike inside `call` cannot be `call` itself. */
export function keepAttemptReadAhead(cell: CellCoordinates | undefined, key: string, attempted: Attempted, call: string): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || scope.argument !== comparable(call)) return;
  scope.attempts ??= new Map<string, Attempted>();
  scope.attempts.set(key, attempted);
}

/** The evaluation kept under `key` in the innermost scope, the cell being calculated's, left kept; else undefined. */
export function peekAttemptReadAhead(cell: CellCoordinates | undefined, key: string): Attempted | undefined {
  const scope = scopes.at(-1);
  return cell && scope?.cell === cell ? scope.attempts?.get(key) : undefined;
}

/** `peekAttemptReadAhead`, the evaluation taken now. */
export function takeAttemptReadAhead(cell: CellCoordinates | undefined, key: string): Attempted | undefined {
  const attempted = peekAttemptReadAhead(cell, key);
  if (attempted !== undefined) scopes.at(-1)?.attempts?.delete(key);
  return attempted;
}
