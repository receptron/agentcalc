import type { CellValue } from "./types";
import type { ExactMatchIndex } from "./exactMatchIndex";
import type { CriteriaIndex } from "./criteriaIndex";
import type { CriteriaOrderIndex } from "./criteriaOrderIndex";

/** A range of stored values only: its cells in reading order, their exact-match index, their index for
 *  equality criteria, and their index for ordering criteria. */
export interface ValueOnlyRange {
  values: readonly CellValue[];
  index: () => ExactMatchIndex;
  criteria: () => CriteriaIndex;
  order: () => CriteriaOrderIndex;
}
