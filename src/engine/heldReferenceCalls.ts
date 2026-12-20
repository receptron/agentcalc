/**
 * Which reference calls are left as written until the argument holding them is read, rather than resolved ahead. Pure.
 */

import { readsOnlyWhenNeeded } from "./pieceByPieceCalls";
import { evaluatesAlike } from "./answersAlike";

/** Where a reference call stands, as the decision reads it. */
export interface ReferenceCallPlace {
  /** Whether an argument read only when needed holds it (heldBackPositions). */
  readonly inArgumentReadWhenNeeded: boolean;
  /** Whether the formula, as first received, names a choosing call or LET. */
  readonly formulaNamesChoice: boolean;
  /** Whether the call's own text answers alike each time: no draw, clock or workbook function, called or handed by name. */
  readonly callAnswersAlike: boolean;
  /** Whether some call holding it in an argument read only when needed is decided ahead not to read that argument. */
  readonly argumentUnread: () => boolean;
}

/** Whether the call is left as written for now. Beside a choosing call every held call waits, so a branch not taken is
 *  never read. Elsewhere only a call that may answer anew waits, and only in an argument decided unread: resolving it
 *  ahead would take its draws though nothing reads it, while an argument that is read needs its reference resolved. */
export const leftUntilRead = ({ inArgumentReadWhenNeeded, formulaNamesChoice, callAnswersAlike, argumentUnread }: ReferenceCallPlace): boolean =>
  inArgumentReadWhenNeeded && (formulaNamesChoice || (!callAnswersAlike && argumentUnread()));

/** Whether every argument a call `name` reads other than those it reads only when needed answers alike each time, so
 *  deciding the call ahead takes no draw its own evaluation would take. */
export const readsAlikeAhead = (name: string, args: readonly string[], isBuiltIn: (called: string) => boolean): boolean =>
  args.every((arg, at) => readsOnlyWhenNeeded(name, at) || evaluatesAlike(arg, isBuiltIn));
