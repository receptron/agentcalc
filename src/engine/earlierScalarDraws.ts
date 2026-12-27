/**
 * The earlier draws a drawing range argument waits on (#605): where the call reads a scalar draw before the range, the
 * range is settled only after that draw, in written order. PERMITTED only in COUNTIFS and SUMIFS, where every argument
 * before the range is a whole `RAND()` at a value place or one the settled path already lets be read after it, no
 * argument after the range draws, no argument holds a value calculated ahead of the call, and the range is written only
 * in numbers, errors, text, logicals and the calls in RANGE_CALLS (so it can settle as no reference). Pure.
 */

import { writtenNames } from "./calledText";
import { blankedLiterals } from "./percentOperator";
import { HELD_VALUE } from "./boundNames";

// Calls whose value arguments before a range are read one scalar at a time: an IFS pair's criterion. XLOOKUP is left out:
// a probe around it evaluates the call twice, so its earlier draws would be taken twice.
const WAITING_CALLS: ReadonlySet<string> = new Set(["COUNTIFS", "SUMIFS"]);
const WHOLE_RAND = /^RAND\(\s*\)$/i;
// The calls a waiting range may write: choices, draws and plain values, none answering a reference or a table.
const RANGE_CALLS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA", "NA", "RAND", "RANDBETWEEN", "ABS", "AND", "OR", "NOT"]);
const LOGICALS: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
const HELD_CALL = new RegExp(String.raw`(?<![\w.])${HELD_VALUE.replace(".", String.raw`\.`)}\s*\(`, "i");
// A sheet mark, a range operator, an absolute mark or an array constant outside text.
const REFERENCE_MARK = /[!:${]/;

/** What a waiting range is checked by: `settlesAfter` for an earlier argument read after it, `draws` for a later one. */
export interface WaitingTests {
  readonly settlesAfter: (arg: string) => boolean;
  readonly draws: (arg: string) => boolean;
}

/** Whether `arg` holds a value calculated ahead of the call (a choice decided, and drawn, before it): its draws are out of
 *  written order already. */
const holdsValue = (arg: string): boolean => HELD_CALL.test(blankedLiterals(arg));

/** Whether `range` is written only in values and RANGE_CALLS, so it settles as an error or one value. */
function settlesAsValue(range: string): boolean {
  const blanked = blankedLiterals(range);
  if (REFERENCE_MARK.test(blanked)) return false;
  return writtenNames(blanked).every(({ name, callOpen }) => (callOpen === -1 ? LOGICALS : RANGE_CALLS).has(name.toUpperCase()));
}

/** The places before `place` holding a whole `RAND()` the call draws first, or null where the rule above permits none.
 *  `args` are as written: a choice among references resolved ahead of the call has drawn already, out of order. */
export function earlierScalarDraws(name: string, args: readonly string[], place: number, rangePlaces: readonly number[], tests: WaitingTests): number[] | null {
  if (!WAITING_CALLS.has(name.toUpperCase()) || !settlesAsValue(args[place] ?? "") || args.some(holdsValue) || args.slice(place + 1).some(tests.draws))
    return null;
  const earlier = args.slice(0, place).map((arg, at) => ({ at, draws: WHOLE_RAND.test(arg.trim()) }));
  const permitted = earlier.every(({ at, draws }) => (draws ? !rangePlaces.includes(at) : tests.settlesAfter(args[at] ?? "")));
  const draws = earlier.filter(({ draws: drawn }) => drawn).map(({ at }) => at);
  return permitted && draws.length > 0 ? draws : null;
}
