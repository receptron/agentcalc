/**
 * Whether reading an argument calculates nothing, told from its text and the written sheet alone: it is left out, an
 * unsigned number, text or logical literal, or a reference to a modest range written only as values or blank, which no
 * formula, the formula's own cell included, could make a loop of. Pure.
 */
import type { EvaluatorContext } from "./evaluatorContext";
import { areaSize } from "./cellArea";
import { rangeOrCellArea } from "./formulaRefs";
import { isPlainLiteral } from "./drawnChoiceDecider";
import { splitSheetReference } from "./sheetReference";
import { isSoleReference } from "./spillCandidate";
import { isUnion } from "./referenceAreas";

/** Past this many cells a range is not looked through, and reads as one that may calculate. */
const MOST_INERT_CELLS = 1024;

type WrittenSheet = Pick<EvaluatorContext, "writtenValuesOnly">;

/** Whether reading `arg` calculates nothing; false wherever that is unknown. */
export function readsInertly(arg: string, { writtenValuesOnly }: WrittenSheet): boolean {
  const text = arg.trim();
  if (text === "" || isPlainLiteral(arg)) return true;
  if (!isSoleReference(text) || isUnion(text) || writtenValuesOnly === undefined) return false;
  const area = rangeOrCellArea(splitSheetReference(text)?.ref ?? text);
  return area !== null && areaSize(area) <= MOST_INERT_CELLS && writtenValuesOnly(text);
}
