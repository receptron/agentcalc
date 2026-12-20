/**
 * What deciding to set aside an argument read only when needed reads of the call holding it, and the placeholders
 * standing for set-aside arguments while the passes run. Pure.
 */

import { codeUnits } from "./codeUnits";
import { readsOnlyWhenNeeded } from "./pieceByPieceCalls";

/** Whether every argument a call `name` reads other than those it reads only when needed answers alike each time
 *  (`answersAlike`), so deciding the call ahead reads what its own evaluation would. */
export const readsAlikeAhead = (name: string, args: readonly string[], answersAlike: (text: string) => boolean): boolean =>
  args.every((arg, at) => readsOnlyWhenNeeded(name, at) || answersAlike(arg));

/** Where in literal-blanked text the argument at `index` of the call whose brackets open at `open` and close at `close`
 *  starts and ends; null when the call has fewer arguments. Brackets and braces nest; a comma inside them is not the
 *  call's. */
export function argumentSpan(blanked: string, open: number, close: number, index: number): { readonly start: number; readonly end: number } | null {
  const commas: number[] = [];
  const depth = { now: 0 };
  codeUnits(blanked.slice(open + 1, close)).forEach((char, at) => {
    if (char === "(" || char === "{" || char === "[") depth.now += 1;
    else if (char === ")" || char === "}" || char === "]") depth.now -= 1;
    else if (char === "," && depth.now === 0) commas.push(open + 1 + at);
  });
  const bounds = [open, ...commas, close];
  const [before, after] = [bounds[index], bounds[index + 1]];
  return before === undefined || after === undefined ? null : { start: before + 1, end: after };
}

/** A span of a formula and the text written in its place. */
export interface SetAsideArgument {
  readonly start: number;
  readonly end: number;
  readonly resolved: string;
}

const FENCE_CHARACTER = "\u0000";

/** A run of NUL longer than any in `formula`, so a placeholder fenced by it matches no string the formula holds. */
export function placeholderFence(formula: string): string {
  const runs = codeUnits(formula).reduce(
    (run, char) => {
      const current = char === FENCE_CHARACTER ? run.current + 1 : 0;
      return { current, longest: Math.max(run.longest, current) };
    },
    { current: 0, longest: 0 },
  );
  return FENCE_CHARACTER.repeat(runs.longest + 1);
}

const placeholder = (fence: string, at: number): string => `"${fence}${at}${fence}"`;

/** `formula` with each set-aside span (disjoint, in order) written as a placeholder string fenced by `fence`. */
export function withPlaceholders(formula: string, setAside: readonly SetAsideArgument[], fence: string): string {
  const parts: string[] = [];
  const rest = setAside.reduce((from, { start, end }, at) => {
    parts.push(formula.slice(from, start), placeholder(fence, at));
    return end;
  }, 0);
  parts.push(formula.slice(rest));
  return parts.join("");
}

/** `text` with every placeholder fenced by `fence` written back, in one pass, as the argument it stands for. */
export const withPlaceholdersRestored = (text: string, setAside: readonly SetAsideArgument[], fence: string): string =>
  setAside.length === 0
    ? text
    : text.replace(new RegExp(`"${fence}(\\d+)${fence}"`, "gu"), (whole, at: string) => setAside[Number(at)]?.resolved ?? whole);
