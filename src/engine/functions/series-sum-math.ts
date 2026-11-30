/**
 * The rule behind SERIESSUM: Σ aᵢ·x^(n+i·m), each power by POWER's rules, the first error answering.
 */

import { power } from "../math-ops";
import { NUM_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";

export interface SeriesTerms {
  x: number;
  firstPower: number;
  step: number;
  coefficients: number[];
}

export function seriesSum({ x, firstPower, step, coefficients }: SeriesTerms): number | SpreadsheetError {
  const terms = coefficients.map((coefficient, index) => {
    const raised = power(x, firstPower + index * step);
    return isSpreadsheetErrorValue(raised) ? raised : coefficient * raised;
  });
  const firstError = terms.find(isSpreadsheetErrorValue);
  if (firstError !== undefined) return firstError;
  const sum = terms.reduce<number>((so, term) => so + (typeof term === "number" ? term : 0), 0);
  return Number.isFinite(sum) ? sum : NUM_ERROR;
}
