/**
 * The cov_type word OLS and WLS read: "nonrobust", "HC0" to "HC3", "cluster", or "HAC:L" with L the
 * Bartlett kernel's maxlags, in any case.
 */

import { isBlankCell } from "../cellEmpty";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { cellIdentity } from "./array-functions-math";
import { COVARIANCE_TYPES, type CovarianceType } from "./robust-covariance-math";

export type CovarianceSpec = { kind: "classic"; type: CovarianceType } | { kind: "cluster" } | { kind: "hac"; maxLags: number };

const HAC_WORD = /^hac:(-?\d+)$/;

const classicOf = (word: string): CovarianceType | undefined => COVARIANCE_TYPES.find((type) => type === word);

/** The spec a cov_type word names: a lag that is not a whole number, or a word not on the list, is
 *  #VALUE!; a negative lag is #NUM!. */
export function covarianceSpec(text: string): CovarianceSpec | SpreadsheetError {
  const word = text.toLowerCase();
  const classic = classicOf(word);
  if (classic) return { kind: "classic", type: classic };
  if (word === "cluster") return { kind: "cluster" };
  const lag = HAC_WORD.exec(word)?.[1];
  if (lag === undefined) return VALUE_ERROR;
  const maxLags = Number(lag);
  return maxLags < 0 ? NUM_ERROR : { kind: "hac", maxLags };
}

/** Whether the spec reads the argument after cov_type: cluster's groups, HAC's use_correction. */
export const takesCovarianceArgument = (spec: CovarianceSpec): boolean => spec.kind !== "classic";

/** Cluster's groups from their labels, each observation's group an index in first-seen order, labels
 *  compared as UNIQUE compares cells (text without regard to case): an error label is that error, an
 *  empty one #VALUE!. */
export function clusterGroups(labels: readonly CellValue[]): { groups: number[]; count: number } | SpreadsheetError {
  const failed = labels.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  if (labels.some(isBlankCell)) return VALUE_ERROR;
  const at = new Map<string, number>();
  const groups = labels.map((label) => {
    const identity = cellIdentity(label);
    const index = at.get(identity) ?? at.size;
    at.set(identity, index);
    return index;
  });
  return { groups, count: at.size };
}
