/**
 * What deciding to set aside an argument read only when needed reads of the call holding it. Pure.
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
