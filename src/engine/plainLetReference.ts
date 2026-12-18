/**
 * The reference a LET passes beside a range operator, read from its text alone: its calculation, after
 * names bound to names are followed, must be a bound name whose value is a plain reference, or a plain
 * reference naming no bound name (`LET(x,B2,y,x,y)` is B2). A calculation that decides on a bound value
 * (`LET(x,,IF(ISBLANK(x),B2,C3))`) or calls anything is declined, as is a LET outside its registered
 * argument count: LET's binding is not repeated here. Pure: the argument count check is injected.
 */

import { callParts } from "./unionCalls";
import { isValidName } from "./boundNames";
import { isSoleReference } from "./spillCandidate";

/** Each bound name, upper-cased, and the plain reference it stands for, or null for any other value. */
type Scope = ReadonlyMap<string, string | null>;

/** Whether LET takes `count` arguments, as its registration says. */
export type TakesLetArguments = (count: number) => boolean;

/** Whether `text` is a cell or range written plainly, perhaps on a sheet: no call, operator or bracket. */
export const isPlainReference = (text: string): boolean => isSoleReference(text);

/** What the value `written` stands for in `scope`: a bound name's reference, a plain reference, or null. */
function boundValue(written: string, scope: Scope): string | null {
  const value = written.trim();
  const named = scope.get(value.toUpperCase());
  if (named !== undefined) return named;
  return isPlainReference(value) ? value : null;
}

/** `outer` with LET's name/value pairs bound in order, each seeing those before it; null for an invalid name. */
function letScope(pairs: string[], outer: Scope): Scope | null {
  const scope = new Map(outer);
  const names = pairs.filter((_, at) => at % 2 === 0);
  if (!names.every((name) => isValidName(name.trim()))) return null;
  names.forEach((name, at) => scope.set(name.trim().toUpperCase(), boundValue(pairs[2 * at + 1] ?? "", scope)));
  return scope;
}

/** The plain reference the calculation `written` answers in `scope`, through a nested LET; or null. */
function calculationReference(written: string, scope: Scope, takes: TakesLetArguments): string | null {
  const calculation = written.trim();
  const named = scope.get(calculation.toUpperCase());
  if (named !== undefined) return named;
  return isPlainReference(calculation) ? calculation : letReferenceIn(calculation, scope, takes);
}

/** The plain reference the LET call `text` answers inside `outer`'s names, or null. */
function letReferenceIn(text: string, outer: Scope, takes: TakesLetArguments): string | null {
  const call = callParts(text);
  if (call?.name !== "LET" || call.args.length % 2 === 0 || !takes(call.args.length)) return null;
  const scope = letScope(call.args.slice(0, -1), outer);
  return scope === null ? null : calculationReference(call.args.at(-1) ?? "", scope, takes);
}

/** The plain reference the LET call `text` passes through, or null for any other text and any LET declined. */
export const plainLetReference = (text: string, takes: TakesLetArguments): string | null => letReferenceIn(text, new Map(), takes);
