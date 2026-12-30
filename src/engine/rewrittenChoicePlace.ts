/** A call's arguments as written, spaces trimmed, and where each starts in the call. */
export interface PlacedArguments {
  args: readonly string[];
  starts: readonly number[];
}

/** The place, in a call rewritten as `after`, of the operand written `text` at `place` in the call as `before`. PERMITTED
 *  only where the rewrite kept the count of arguments and the operand lies wholly in one argument the rewrite left exactly
 *  as written, so the same characters stand at the moved place; null for anything else. */
export function placeAfterRewrite(before: PlacedArguments, after: PlacedArguments, place: number, text: string): number | null {
  if (!isPlaced(before) || !isPlaced(after) || before.args.length !== after.args.length) return null;
  if (!Number.isInteger(place) || text.length === 0) return null;
  const at = before.args.findIndex((arg, index) => holds(arg, before.starts[index], place, text));
  const [from, to] = [before.starts[at], after.starts[at]];
  if (from === undefined || to === undefined || after.args[at] !== before.args[at]) return null;
  return place - from + to;
}

const isPlaced = ({ args, starts }: PlacedArguments): boolean =>
  args.length === starts.length && starts.every((start) => Number.isInteger(start) && start >= 0);

const holds = (arg: string, start: number | undefined, place: number, text: string): boolean =>
  start !== undefined && place >= start && arg.startsWith(text, place - start);
