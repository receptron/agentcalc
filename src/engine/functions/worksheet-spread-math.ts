/**
 * The worksheet spreads STDEV, VAR, their P and A forms, DEVSQ and the database D forms: the library's spreads while
 * their squared deviations hold in doubles, worked exactly past that range (rangeSafeSpread.ts). Pure.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { sumOfSquaredDeviations } from "./analysis-math";
import { rangeSafeSpread, type SpreadShape } from "./rangeSafeSpread";
import { sampleSquaredDeviations } from "./statistical-math";

type Spread = (values: number[]) => number | SpreadsheetError;

const MIN_SAMPLE_SIZE = 2;

const SAMPLE: SpreadShape = { divisor: (count) => count - 1, root: false };
const POPULATION: SpreadShape = { divisor: (count) => count, root: false };
const SUM: SpreadShape = { divisor: () => 1, root: false };
const asRoot = (shape: SpreadShape): SpreadShape => ({ ...shape, root: true });

const spreadOver =
  (least: number, tooFew: SpreadsheetError, plainSum: (values: number[]) => number, shape: SpreadShape): Spread =>
  (values) =>
    values.length < least ? tooFew : rangeSafeSpread(values, plainSum(values), shape);

export const worksheetSampleVariance = spreadOver(MIN_SAMPLE_SIZE, DIV_ZERO_ERROR, sampleSquaredDeviations, SAMPLE);
export const worksheetSampleStdev = spreadOver(MIN_SAMPLE_SIZE, DIV_ZERO_ERROR, sampleSquaredDeviations, asRoot(SAMPLE));
export const worksheetPopulationVariance = spreadOver(1, DIV_ZERO_ERROR, sumOfSquaredDeviations, POPULATION);
export const worksheetPopulationStdev = spreadOver(1, DIV_ZERO_ERROR, sumOfSquaredDeviations, asRoot(POPULATION));
export const worksheetSquaredDeviations = spreadOver(1, NUM_ERROR, sumOfSquaredDeviations, SUM);
