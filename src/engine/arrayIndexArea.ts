/**
 * INDEX given an array of positions over a union (`INDEX((A1:A2,A3:A4),{1,2},1,area)`) answers element by element, and
 * every element reads the same area: the call is rewritten with its area_num written as calculated before it is taken
 * element by element, so an area that draws (`IF(RAND()<0.5,1,2)`) is calculated once per INDEX call and no answer
 * mixes two areas.
 */
import type { FormulaValue } from "./types";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { writtenTextOrLogical, type LiftedCall } from "./arrayMatchType";

const AREA_PLACE = 3;
const INDEX_ARGUMENT_COUNT = 4;
const POSITION_PLACES = [1, 2];
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/;

/** The INDEX call with its area_num written as calculated, when a position is an array and the area is not written as
 *  a plain number; null to evaluate the call as written. */
export function indexCallOverArray({ name, args, liftsAt, evaluate, writableAsValue }: LiftedCall): string | null {
  const areaText = (args[AREA_PLACE] ?? "").trim();
  if (args.length !== INDEX_ARGUMENT_COUNT || areaText === "" || PLAIN_NUMBER.test(areaText)) return null;
  if (!POSITION_PLACES.some(liftsAt) || liftsAt(AREA_PLACE)) return null;
  const area = evaluate(areaText);
  if (typeof area !== "number" && !writableAsValue(areaText)) return null;
  const written = writtenArea(area);
  return written === null || written === areaText ? null : `${name}(${[...args.slice(0, AREA_PLACE), written].join(",")})`;
}

/** An area as the rewritten call writes it: a number JavaScript writes in plain digits, an error as its code, a text or
 *  a logical value as itself; null for anything else (a table, a number written with an exponent), read again. */
function writtenArea(area: FormulaValue): string | null {
  if (typeof area === "number") return PLAIN_NUMBER.test(String(area)) ? String(area) : null;
  return isSpreadsheetErrorValue(area) ? area.code : writtenTextOrLogical(area);
}
