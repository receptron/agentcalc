import { standsAlone } from "./operandAlone";

/** A call's arguments as written, spaces trimmed, and where each starts in the call. */
export interface PlacedArguments {
  args: readonly string[];
  starts: readonly number[];
}

/** The place, in a call rewritten as `after`, of the operand written `text` at `place` in the call as `before`. PERMITTED
 *  only where the rewrite kept the count of arguments and the operand stands alone (operandAlone.ts) in one argument the
 *  rewrite left exactly as written, so the same characters stand at the moved place; null for anything else, a draw or
 *  read beside it included, as its handed value may turn away the hold of a draw beside it (liftDrawHold.ts). */
export function placeAfterRewrite(before: PlacedArguments, after: PlacedArguments, place: number, text: string): number | null {
  if (!isPlaced(before) || !isPlaced(after) || before.args.length !== after.args.length) return null;
  if (!Number.isInteger(place) || text.length === 0) return null;
  const at = before.args.findIndex((arg, index) => standsAt(arg, before.starts[index], place, text));
  const [from, to] = [before.starts[at], after.starts[at]];
  if (from === undefined || to === undefined || after.args[at] !== before.args[at]) return null;
  return place - from + to;
}

const isPlaced = ({ args, starts }: PlacedArguments): boolean =>
  args.length === starts.length && starts.every((start) => Number.isInteger(start) && start >= 0);

const standsAt = (arg: string, start: number | undefined, place: number, text: string): boolean =>
  start !== undefined && standsAlone(arg, start, { place, text });
