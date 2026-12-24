/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), kept for the cell being calculated so the
 * second calculation takes the first's value and an argument that draws is drawn once. A cell being calculated is a
 * fresh object each time, so nothing kept outlives the calculation of the formula that kept it.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";

const kept = new WeakMap<CellCoordinates, Map<string, FormulaValue[]>>();

/** The key an argument is kept under: the call's name, the argument's place and every argument as written. */
export const readAheadKey = (name: string, args: readonly string[], at: number): string =>
  [name.toUpperCase(), String(at), ...args.map((arg) => arg.trim())].join("\u0000");

/** Keeps `value`, read ahead for the cell being calculated, to be taken once. Outside a cell nothing is kept. */
export function keepReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue): void {
  if (!cell) return;
  const values = kept.get(cell) ?? new Map<string, FormulaValue[]>();
  values.set(key, [...(values.get(key) ?? []), value]);
  kept.set(cell, values);
}

/** The earliest value kept under `key` and not yet taken, taken now; undefined when none is. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const values = cell ? kept.get(cell) : undefined;
  const queue = values?.get(key);
  if (!values || !queue || queue.length === 0) return undefined;
  const [value, ...rest] = queue;
  values.set(key, rest);
  return value === undefined ? undefined : { value };
}
