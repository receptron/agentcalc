/**
 * Values a reading ahead calculated for an argument that the call's own calculation then calculates again (INDEX's
 * area_num, read for its error before INDEX is taken element by element), so the second calculation takes the first's
 * value and an argument that draws is drawn once. A value is kept in the scope of the call whose reading read it ahead,
 * and only where that call writes the INDEX call once; it is taken by that call's own later probe, or by the evaluation
 * the call asks for directly, and is gone once the call ends. Anything deeper, or any other call, reads its own.
 */
import type { CellCoordinates } from "./cellCoordinates";
import type { FormulaValue } from "./types";
import { blankedLiterals } from "./percentOperator";

// `kept` is made on the first value kept: most calls keep none. An evaluation scope keeps nothing; it marks how deep in
// the call's evaluations a taker is.
interface Scope {
  cell: CellCoordinates | undefined;
  evaluation?: true;
  written?: { text: string; inLiteral: boolean[] };
  kept?: Map<string, FormulaValue[]>;
}

const scopes: Scope[] = [];

function withScope<T>(scope: Scope, evaluate: () => T): T {
  scopes.push(scope);
  try {
    return evaluate();
  } finally {
    scopes.pop();
  }
}

/** `evaluate`, the call whose arguments are `written`, with the values read ahead while it runs kept until it ends. */
export const withReadAheadScope = <T>(cell: CellCoordinates | undefined, written: string | undefined, evaluate: () => T): T =>
  withScope({ cell, written: written === undefined ? undefined : comparable(written) }, evaluate);

/** `evaluate`, an evaluation a call asks for, one level deeper: a call two levels down is not the call that read ahead. */
export const withReadAheadEvaluation = <T>(cell: CellCoordinates | undefined, evaluate: () => T): T => withScope({ cell, evaluation: true }, evaluate);

/** The key an argument is kept under: the call's name, the argument's place and every argument as written. */
export const readAheadKey = (name: string, args: readonly string[], at: number): string =>
  [name.toUpperCase(), String(at), ...args.map((arg) => arg.trim())].join("\u0000");

/** `text` as calls are compared, case and spaces aside, a text literal's inside as written and marked so. */
function comparable(text: string): { text: string; inLiteral: boolean[] } {
  const blanked = blankedLiterals(text);
  const kept = [...text].flatMap((char, at) => {
    const inLiteral = blanked[at] !== char;
    return !inLiteral && /\s/.test(char) ? [] : [{ char: inLiteral ? char : char.toUpperCase(), inLiteral }];
  });
  return { text: kept.map(({ char }) => char).join(""), inLiteral: kept.map(({ inLiteral }) => inLiteral) };
}

/** Whether the scope's call writes `call` once outside its text literals: written twice, one reading could not be told
 *  from the other's. */
function writesOnce(scope: Scope, call: string): boolean {
  const written = scope.written;
  if (written === undefined) return true;
  const sought = comparable(call).text;
  const starts = written.inLiteral.filter((inLiteral, at) => !inLiteral && written.text.startsWith(sought, at));
  return starts.length === 1;
}

/** Keeps `value`, read ahead for the cell being calculated by `call`, in the innermost scope when it is a call's that
 *  writes `call` once; nothing outside a cell or such a scope. */
export function keepReadAhead(cell: CellCoordinates | undefined, key: string, value: FormulaValue, call: string): void {
  const scope = scopes.at(-1);
  if (!cell || scope?.cell !== cell || scope.evaluation || !writesOnce(scope, call)) return;
  const kept = scope.kept ?? new Map<string, FormulaValue[]>();
  scope.kept = kept;
  const queue = kept.get(key);
  if (queue) queue.push(value);
  else kept.set(key, [value]);
}

/** The call scope a value may be taken from: the innermost, for the call's own probes, or the one just outside the
 *  evaluation it asked for; both of the cell being calculated. */
function takingScope(cell: CellCoordinates): Scope | undefined {
  const [inner, outer] = [scopes.at(-1), scopes.at(-2)];
  const callScope = inner?.evaluation ? outer : inner;
  return inner?.cell === cell && callScope?.cell === cell && !callScope.evaluation ? callScope : undefined;
}

/** The earliest value kept under `key` where a value may be taken, taken now; undefined when none is. */
export function takeReadAhead(cell: CellCoordinates | undefined, key: string): { value: FormulaValue } | undefined {
  const queue = cell ? takingScope(cell)?.kept?.get(key) : undefined;
  if (!queue || queue.length === 0) return undefined;
  const [value] = queue.splice(0, 1);
  return value === undefined ? undefined : { value };
}
