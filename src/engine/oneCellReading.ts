import { isPublicBuiltIn } from "./registry";
import { lastUnreadPlace } from "./readsNothingBefore";
import { callParts } from "./unionCalls";
import { keepsDrawnArgument, keptKey } from "./computedRangeReads";
import { evaluatesAlike } from "./answersAlike";

/** Whether `choice`'s own reading reads a one-cell call at a place in it as its decision did. PERMITTED only where
 *  nothing stands read before the call (readsNothingBefore.ts: the decision may skip or reorder what does) and the call
 *  is a whole drawing argument whose drawn value the reading keeps (`keepsDrawnArgument`), beside arguments that each
 *  answer alike (`evaluatesAlike`). A handed value turns away the hold liftDrawHold.ts would take of a drawing sibling,
 *  and a call that draws nothing saves no draw, so either is calculated again, as is anything else. The choice is scanned once, however many calls it notes. */
export function oneCellReading(choice: string): (place: number, text: string) => boolean {
  const scanned: { call?: ReturnType<typeof callParts>; last?: number } = {};
  return (place, text) => {
    scanned.call ??= callParts(choice);
    scanned.last ??= lastUnreadPlace(choice);
    return scanned.call !== null && place <= scanned.last && handsOnlyDraw(scanned.call.name, scanned.call.args, text);
  };
}

/** Whether the call `name` over `args` keeps `text`, a whole drawing argument, and draws in no other argument. */
const handsOnlyDraw = (name: string, args: readonly string[], text: string): boolean =>
  keepsDrawnArgument(name, args, text) && args.every((arg) => keptKey(arg) === keptKey(text) || evaluatesAlike(arg, isPublicBuiltIn));
