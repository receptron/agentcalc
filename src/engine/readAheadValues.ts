/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), so the second calculation takes the first's
 * value and an argument that draws is drawn once. A reader opens a scope around its reading of one argument and its
 * calculation of the same argument, and nothing else. A value is kept only where that argument is the INDEX call itself,
 * so the only call that can take it is that argument's own: any other INDEX evaluated inside is written within it and
 * so cannot be written alike. It is taken once, earliest first, in that scope only, and is gone when the scope ends.
 * A scope also keeps single values apart from that queue, one per key (a catcher's first argument, caughtArgument.ts).
 * A call checked in a reader's scope of that call may hand what its argument's reading kept to its own calculation (TRIMRANGE).
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";

// `kept` and `single` are made on the first one kept: most readings keep none.
interface Scope {
  cell: CellCoordinates | undefined;
  argument: string;
  kept?: Map<string, FormulaValue[]>;
  single?: Map<string, FormulaValue>;
  // The call `kept` was handed for (leaveReadAheadArgumentHanding), which only that call's scope takes.
  handedFor?: string;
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

/** Whether a reader of `cell` has a scope open: outside one, a reading's values are kept nowhere. */
export const readsInScope = (cell: CellCoordinates | undefined): boolean => cell !== undefined && scopes.at(-1)?.cell === cell;

/** Whether the innermost scope, the cell being calculated's, is the reading of `call` itself. */
export const readsArgument = (cell: CellCoordinates | undefined, call: string): boolean =>
  cell !== undefined && scopes.at(-1)?.cell === cell && scopes.at(-1)?.argument === comparable(call);

/** Closes the innermost scope, handing its queued values to the scope around it when that is the same cell's, marked
 *  as handed for `call`: a call read in a reader's scope of that call keeps what its argument's reading read. */
export function leaveReadAheadArgumentHanding(call: string): void {
  const { cell, kept } = scopes.pop() ?? {};
  const outer = scopes.at(-1);
  if (!kept || !outer || cell === undefined || outer.cell !== cell) return;
  const into = outer.kept ?? new Map<string, FormulaValue[]>();
  outer.kept = into;
  outer.handedFor = comparable(call);
  kept.forEach((queue, key) => into.set(key, [...(into.get(key) ?? []), ...queue]));
}

/** `enterReadAheadArgument`, taking what the innermost scope, the same cell's, was handed for `call`: only that call's
 *  own reading or calculation, inside the reader's scope of that call, asks for it. */
export function enterReadAheadArgumentOf(cell: CellCoordinates | undefined, argument: string, call: string): void {
  const outer = scopes.at(-1);
  const handed = cell !== undefined && outer?.cell === cell && outer.handedFor === comparable(call) ? outer.kept : undefined;
  if (outer && handed) delete outer.kept;
  scopes.push({ cell, argument: comparable(argument), ...(handed ? { kept: handed } : {}) });
}

/** Carries the innermost scope, the same cell's, over to `to` when it is the reading of `from` and a reading rewrote
 *  the call (an operand written as the reference it answers): the same occurrence, so what was kept for `from` is
 *  kept for `to`, each key renamed by `rekey`, given what is kept under it. */
export function carryReadAheadThroughRewrite(
  cell: CellCoordinates | undefined,
  from: string,
  to: string,
  rekey: (key: string, values: readonly FormulaValue[]) => string,
): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || scope.argument !== comparable(from)) return;
  scope.argument = comparable(to);
  if (scope.kept) scope.kept = new Map([...scope.kept].map(([key, queue]) => [rekey(key, queue), queue]));
  if (scope.single) scope.single = new Map([...scope.single].map(([key, value]) => [rekey(key, [value]), value]));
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

/** Whether the innermost scope, the cell being calculated's, keeps any queued value: most calculations never look further. */
export function keepsReadAhead(cell: CellCoordinates | undefined): boolean {
  const scope = scopes.at(-1);
  return cell !== undefined && scope?.cell === cell && scope.kept !== undefined && [...scope.kept.values()].some((queue) => queue.length > 0);
}

/** Whether the innermost scope keeps any queued value and is the reading of `call` itself: only that call's own calculation takes
 *  what was kept for it. */
export function readsAheadFor(cell: CellCoordinates | undefined, call: string): boolean {
  return keepsReadAhead(cell) && scopes.at(-1)?.argument === comparable(call);
}

/** Each key the innermost scope, the reading of `call` itself, keeps a queued value under, with those values; none
 *  for another scope. */
export function keptReadAheadFor(cell: CellCoordinates | undefined, call: string): (readonly [string, readonly FormulaValue[]])[] {
  const kept = readsAheadFor(cell, call) ? scopes.at(-1)?.kept : undefined;
  return kept === undefined ? [] : [...kept].filter(([, queue]) => queue.length > 0);
}

/** The earliest value kept under `key` in the innermost scope, the cell being calculated's, taken now; else undefined. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const scope = scopes.at(-1);
  const queue = cell && scope?.cell === cell ? scope.kept?.get(key) : undefined;
  if (!queue || queue.length === 0) return undefined;
  const [value] = queue.splice(0, 1);
  return value === undefined ? undefined : { value };
}

/** Keeps `value`, read ahead for the cell being calculated by `call`, under `key` in the innermost scope when its argument
 *  is `call`: one per key, as a call written alike inside `call` cannot be `call` itself. */
export function keepSingleReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue, call: string): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || scope.argument !== comparable(call)) return;
  scope.single ??= new Map<string, FormulaValue>();
  scope.single.set(key, value);
}

/** The value kept under `key` in the innermost scope, the cell being calculated's, left kept; else undefined. */
export function peekSingleReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const scope = scopes.at(-1);
  const value = cell && scope?.cell === cell ? scope.single?.get(key) : undefined;
  return value === undefined ? undefined : { value };
}

/** `peekSingleReadAhead`, the value taken now. */
export function takeSingleReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const kept = peekSingleReadAhead(cell, key);
  if (kept !== undefined) scopes.at(-1)?.single?.delete(key);
  return kept;
}
