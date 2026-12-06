/**
 * The rule behind SERIESSUM: Σ aᵢ·x^(n+i·m), each power by POWER's rules, the first error answering. A
 * power of a negative x that is not whole adds nothing: Excel takes no odd root here, where POWER does
 * (`SERIESSUM(-8,1/3,1,{1})` is 0, formulon's recorded Mac Excel 365 answer).
 */

import { power } from "../math-ops";
import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";

export interface SeriesTerms {
  x: number;
  firstPower: number;
  step: number;
  coefficients: number[];
}

const seriesPower = (x: number, exponent: number): number | SpreadsheetError => (x < 0 && !Number.isInteger(exponent) ? 0 : power(x, exponent));

export function seriesSum({ x, firstPower, step, coefficients }: SeriesTerms): number | SpreadsheetError {
  const terms = coefficients.map((coefficient, index) => {
    const raised = seriesPower(x, firstPower + index * step);
    return isSpreadsheetErrorValue(raised) ? raised : coefficient * raised;
  });
  const firstError = terms.find(isSpreadsheetErrorValue);
  if (firstError !== undefined) return firstError;
  const sum = terms.reduce<number>((so, term) => so + (typeof term === "number" ? term : 0), 0);
  return Number.isFinite(sum) ? sum : NUM_ERROR;
}
