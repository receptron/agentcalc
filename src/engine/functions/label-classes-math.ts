/**
 * Cluster labels read as classes, as scikit-learn's LabelEncoder reads them: each distinct label one class,
 * text alike without regard to case (as CONFUSION.MATRIX compares labels). Pure.
 */

import { cellIdentity } from "./array-functions-math";
import type { Label } from "./metric-pairs-math";

export interface LabelClasses {
  /** Each label's class, numbered from 0 in the order the classes first appear. */
  classes: number[];
  /** How many rows each class holds. */
  sizes: number[];
}

/** The class of each label and the size of each class. */
export function labelClasses(labels: readonly Label[]): LabelClasses {
  const numbering = new Map<string, number>();
  const classes = labels.map((label) => {
    const identity = cellIdentity(label);
    const known = numbering.get(identity);
    if (known !== undefined) return known;
    numbering.set(identity, numbering.size);
    return numbering.size - 1;
  });
  const sizes = Array.from({ length: numbering.size }, () => 0);
  classes.forEach((at) => (sizes[at] = (sizes[at] ?? 0) + 1));
  return { classes, sizes };
}
