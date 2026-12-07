import type { CellValue } from "./types";
import type { ExactMatchIndex } from "./exactMatchIndex";
import type { CriteriaIndex } from "./criteriaIndex";

/** A range of stored values only: its cells in reading order, their exact-match index, and their
 *  index for equality criteria. */
export interface ValueOnlyRange {
  values: readonly CellValue[];
  index: () => ExactMatchIndex;
  criteria: () => CriteriaIndex;
}
