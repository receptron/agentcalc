/**
 * The earlier draws a drawing range argument waits on (#605): where the call reads a scalar draw before the range, the
 * range is settled only after that draw, in written order. PERMITTED only for a few calls, and only where every argument
 * before the range is a whole `RAND()` at a value place or one the settled path already lets be read after it. Pure.
 */

// Calls whose value arguments before a range are read one scalar at a time: an IFS pair's criterion. XLOOKUP is left out:
// a probe around it evaluates the call twice, so its earlier draws would be taken twice.
const WAITING_CALLS: ReadonlySet<string> = new Set(["COUNTIFS", "SUMIFS"]);
const WHOLE_RAND = /^RAND\(\s*\)$/i;

/** The places before `place` holding a whole `RAND()` the call draws first, or null where the call, a range place
 *  holding one, or another earlier argument `settlesAfter` refuses, permits none. */
export function earlierScalarDraws(
  name: string,
  args: readonly string[],
  place: number,
  rangePlaces: readonly number[],
  settlesAfter: (arg: string) => boolean,
): number[] | null {
  if (!WAITING_CALLS.has(name.toUpperCase())) return null;
  const earlier = args.slice(0, place).map((arg, at) => ({ at, draws: WHOLE_RAND.test(arg.trim()) }));
  const permitted = earlier.every(({ at, draws }) => (draws ? !rangePlaces.includes(at) : settlesAfter(args[at] ?? "")));
  const draws = earlier.filter(({ draws: drawn }) => drawn).map(({ at }) => at);
  return permitted && draws.length > 0 ? draws : null;
}
