/**
 * MERGE's validate, as pandas' `merge(validate=)`: which sides' keys must not repeat. A key repeats as
 * the join matches it (blank equals blank, 1 never equals "1"), so a cross join, every row with the
 * same empty key, has unique keys only on a side with at most one row, as in pandas.
 */

import { keysIdentity, type MergeSide } from "./table-merge-math";

export type MergeValidation = "one_to_one" | "one_to_many" | "many_to_one" | "many_to_many";

const VALIDATIONS = new Map<string, MergeValidation>([
  ["one_to_one", "one_to_one"],
  ["1:1", "one_to_one"],
  ["one_to_many", "one_to_many"],
  ["1:m", "one_to_many"],
  ["many_to_one", "many_to_one"],
  ["m:1", "many_to_one"],
  ["many_to_many", "many_to_many"],
  ["m:m", "many_to_many"],
]);

/** The validation a name says, in any case; null for a name pandas does not know. */
export const validationNamed = (name: string): MergeValidation | null => VALIDATIONS.get(name.toLowerCase()) ?? null;

/** Whether the left side's keys, and the right side's, must be unique. */
const UNIQUE_SIDES = new Map<MergeValidation, readonly [boolean, boolean]>([
  ["one_to_one", [true, true]],
  ["one_to_many", [true, false]],
  ["many_to_one", [false, true]],
  ["many_to_many", [false, false]],
]);

/** Whether no two rows of `side` have the same keys. */
export const hasUniqueKeys = (side: MergeSide): boolean => new Set(side.body.map((_row, index) => keysIdentity(side, index))).size === side.body.length;

/** Whether the join is what `validation` says it is: false where pandas raises a MergeError. */
export function isValidMerge(left: MergeSide, right: MergeSide, validation: MergeValidation): boolean {
  const [leftUnique, rightUnique] = UNIQUE_SIDES.get(validation) ?? [false, false];
  return (!leftUnique || hasUniqueKeys(left)) && (!rightUnique || hasUniqueKeys(right));
}
