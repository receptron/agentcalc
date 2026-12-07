import { isSoleReference } from "../spillCandidate";

/** The reference REDUCE's and SCAN's accumulator starts as, so that `ISREF(a)` and `ROW(a)` read it as a
 *  LAMBDA's parameter does (`REDUCE(A1,…)`); null when the initial value is not written as a reference. */
export function initialReference(written: string | undefined): string | null {
  return written !== undefined && isSoleReference(written) ? written.trim() : null;
}
