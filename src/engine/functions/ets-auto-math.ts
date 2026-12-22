/**
 * ETS.AUTO: every ETS model statsforecast's AutoETS tries by default, each fitted by maximum likelihood as ETS fits
 * it (statsmodels' ETSModel), and the one with the least information criterion. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { unmetered, type WorkMeter } from "../workMeter";
import { etsInformation, type EtsInformation } from "./ets-forecast-math";
import { fitEts, type EtsFit } from "./ets-fit-math";
import { etsNames, etsSpecOf, isMultiplicative, shortName, type EtsSpec } from "./ets-model-math";
import type { Read } from "./table-args";

export const ETS_CRITERIA = ["aicc", "aic", "bic"] as const;
export type EtsCriterion = (typeof ETS_CRITERIA)[number];

// AutoETS's default "ZZZ" without a multiplicative trend, in its order; additive errors never meet a
// multiplicative season, whose variance AutoETS (as R's ets) refuses.
const ERRORS = ["A", "M"];
const TRENDS = ["N", "A", "Ad"];
const SEASONS = ["N", "A", "M"];
const CANDIDATE_CODES = ERRORS.flatMap((error) => TRENDS.flatMap((trend) => SEASONS.map((season) => error + trend + season))).filter(
  (code) => !(code.startsWith("A") && code.endsWith("M")),
);

export interface EtsCandidate {
  code: string;
  spec: EtsSpec;
  fit: EtsFit;
  information: EtsInformation;
}

/** The candidates the series admits: a season only with a period, multiplicative parts only over positive values,
 *  and only as many states as `fits` allows. */
export function etsCandidateSpecs(values: readonly number[], period: number | undefined, fits: (spec: EtsSpec) => boolean): EtsSpec[] {
  const positive = values.every((value) => value > 0);
  return CANDIDATE_CODES.flatMap((code) => {
    if (period === undefined && !code.endsWith("N")) return [];
    const spec = etsSpecOf(code, period);
    if (isSpreadsheetErrorValue(spec) || (isMultiplicative(spec) && !positive) || !fits(spec)) return [];
    return [spec];
  });
}

/** Each admitted candidate fitted, with its criteria; a fit that fails, or a criterion that is not finite (too few
 *  points for the parameters), leaves the candidate out. */
export function fitCandidates(specs: readonly EtsSpec[], values: readonly number[], criterion: EtsCriterion, meter: WorkMeter = unmetered): EtsCandidate[] {
  return specs.flatMap((spec) => {
    const fit = fitEts(spec, values, meter);
    if (isSpreadsheetErrorValue(fit)) return [];
    const information = etsInformation(fit.logLikelihood, etsNames(spec).length, values.length);
    return Number.isFinite(information[criterion]) ? [{ code: shortName(spec), spec, fit, information }] : [];
  });
}

/** The candidates by the criterion, least first (the earlier candidate first on a tie); none is #NUM!. */
export function rankedCandidates(candidates: readonly EtsCandidate[], criterion: EtsCriterion): Read<EtsCandidate[]> {
  if (candidates.length === 0) return NUM_ERROR;
  return candidates.toSorted((a, b) => a.information[criterion] - b.information[criterion]);
}
