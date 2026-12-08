/**
 * When a range read made earlier in a calculation still gives what reading the range again would.
 * A read changes nothing only when it calculates nothing: no read is being traced for loops, no table
 * still to be calculated could spill into the range, and every formula in it is answered. After that
 * its cells change only when an undone probe takes answers back or a table spills into the sheet, so a
 * read is stamped with both counts and stands while neither moves. Pure.
 */

/** The counts that move whenever a sheet's calculated cells can change once their formulas are answered. */
export interface ReadStamp {
  /** The calculation's count of undone probes. */
  undone: number;
  /** How many cells tables have spilled into on the sheet read. */
  spilled: number;
}

/** What decides whether reading a range now would calculate anything. */
export interface ReadConditions {
  traced: boolean;
  spillPending: boolean;
  formulasAnswered: boolean;
}

export const isSameStamp = (first: ReadStamp, second: ReadStamp): boolean => first.undone === second.undone && first.spilled === second.spilled;

/** Whether reading the range now calculates nothing and notes no read, so the read may be kept or reused. */
export const readCalculatesNothing = ({ traced, spillPending, formulasAnswered }: ReadConditions): boolean => !traced && !spillPending && formulasAnswered;

/** Whether a read kept at `kept` still stands now, at `now`, under `conditions`. */
export const keptReadStands = (kept: ReadStamp | undefined, now: ReadStamp, conditions: ReadConditions): boolean =>
  kept !== undefined && readCalculatesNothing(conditions) && isSameStamp(kept, now);
