/**
 * INDEX given an array of positions over a union (`INDEX((A1:A2,A3:A4),{1,2},1,area)`) answers element by element, and
 * every element reads the same area: the call is rewritten with its area_num written as calculated before it is taken
 * element by element, so an area that draws (`IF(RAND()<0.5,1,2)`) and answers one value is calculated once per INDEX
 * call and no answer mixes two areas. An area that could answer an array (`INDEX(A1:A2,2)`) is read per element.
 */
import type { FormulaValue } from "./types";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { writtenTextOrLogical, type LiftedCall } from "./arrayMatchType";
import { unionPieces } from "./referenceAreas";

const AREA_PLACE = 3;
const INDEX_ARGUMENT_COUNT = 4;
const POSITION_PLACES = [1, 2];
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The INDEX call with its area_num written as calculated, when its reference is written as a reference or union, a
 *  position is an array, no argument names a sheet the workbook lacks (a missing sheet anywhere fails the call before
 *  its area is read) and the area is not written as a plain number; null to evaluate the call as written. */
export function indexCallOverArray({ name, args, liftsAt, evaluate, writableAsValue, onKnownSheets }: LiftedCall): string | null {
  const areaText = (args[AREA_PLACE] ?? "").trim();
  const areas = unionPieces(args[0] ?? "");
  if (args.length !== INDEX_ARGUMENT_COUNT || areas === null || areaText === "" || PLAIN_NUMBER.test(areaText)) return null;
  if (!POSITION_PLACES.some(liftsAt) || liftsAt(AREA_PLACE)) return null;
  if (!args.every(onKnownSheets) || !writableAsValue(areaText)) return null;
  const written = writtenArea(evaluate(areaText), areas.length);
  return written === null || written === areaText ? null : `${name}(${[...args.slice(0, AREA_PLACE), written].join(",")})`;
}

/** An area as the rewritten call writes it: a number as the whole area it picks (0 below the first, one past the
 *  last beyond it, which INDEX answers with the same errors), an error as its code, a text or a logical value as
 *  itself; null for anything else (a table), read again. */
function writtenArea(area: FormulaValue, areaCount: number): string | null {
  if (typeof area === "number") return Number.isFinite(area) ? String(Math.min(Math.max(Math.trunc(area), 0), areaCount + 1)) : null;
  return isSpreadsheetErrorValue(area) ? area.code : writtenTextOrLogical(area);
}
