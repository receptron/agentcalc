/**
 * SURVREG: not an Excel or Google Sheets function; the parametric accelerated failure time regressions of
 * lifelines' WeibullAFTFitter, LogNormalAFTFitter and LogLogisticAFTFitter. Durations and events are read as
 * COXPH reads them; the rules live in survreg-math.ts and survreg-laws.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { coxSubjects } from "./cox-subjects";
import { defaultNames } from "./ols-math";
import { DISTRIBUTIONS, type Distribution } from "./survreg-laws";
import { aftMedian, aftSummary, fitAft, type AftFit, type AftSubject } from "./survreg-math";
import { cellGridUnlessOversized, type Read } from "./table-args";
import { blockCount, blockFirstError, blockHeight, isSparse, type CellBlock } from "./cellBlock";
import { wordArg } from "./wordArg";

const [DURATIONS_AT, EVENTS_AT, COVARIATES_AT, DISTRIBUTION_AT, PART_AT] = [0, 1, 2, 3, 4];
const PARTS: readonly ("summary" | "predict")[] = ["summary", "predict"];

/** The subjects with the logarithm of each duration; a duration of 0 has none and is #NUM!. */
function aftSubjects(durations: readonly CellValue[], events: readonly CellValue[], covariates: readonly (readonly CellValue[])[]): Read<AftSubject[]> {
  const subjects = coxSubjects(durations, events, covariates, null);
  if (isSpreadsheetErrorValue(subjects)) return subjects;
  if (subjects.some((subject) => subject.duration === 0)) return NUM_ERROR;
  return subjects.map(({ duration, event, x }) => ({ duration, event, x }));
}

/** Each row's median survival time: blank where a covariate is blank, #VALUE! where one is not a number. */
function predictions(fit: AftFit, covariates: readonly (readonly CellValue[])[], distribution: Distribution): CellValue[][] {
  return covariates.map((row): CellValue[] => {
    if (row.some((cell) => cell === "")) return [""];
    const x = row.filter((cell): cell is number => typeof cell === "number");
    return [x.length === row.length ? aftMedian(fit, x, distribution) : VALUE_ERROR];
  });
}

/** Where an argument is too large to lay out: lengths that differ #N/A, then the first error cell of durations, events
 *  and covariates, as coxSubjects checks them; else #NUM!, the layout cap, before any subject is formed. */
function oversizedSubjectsError(covariates: CellBlock, durations: CellBlock, events: CellBlock): SpreadsheetError {
  const height = blockHeight(covariates);
  if (blockCount(durations) !== height || blockCount(events) !== height) return NA_ERROR;
  return [durations, events, covariates].map(blockFirstError).find((error) => error !== undefined) ?? NUM_ERROR;
}

// SURVREG(durations, events, covariates, [distribution], [part])
const survregHandler: FunctionHandler = (args, context) => {
  const covariates = cellGridUnlessOversized(args, context, COVARIATES_AT);
  const durations = cellGridUnlessOversized(args, context, DURATIONS_AT);
  const events = cellGridUnlessOversized(args, context, EVENTS_AT);
  if (isSparse(covariates) || isSparse(durations) || isSparse(events)) return oversizedSubjectsError(covariates, durations, events);
  const subjects = aftSubjects(durations.flat(), events.flat(), covariates);
  if (isSpreadsheetErrorValue(subjects)) return subjects;
  const distribution = wordArg(args, context, DISTRIBUTION_AT, DISTRIBUTIONS, "weibull");
  if (isSpreadsheetErrorValue(distribution)) return distribution;
  const part = wordArg(args, context, PART_AT, PARTS, "summary");
  if (isSpreadsheetErrorValue(part)) return part;
  if (!subjects.some((subject) => subject.event)) return DIV_ZERO_ERROR;
  const fit = fitAft(subjects, distribution);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return part === "predict" ? predictions(fit, covariates, distribution) : aftSummary(fit, defaultNames(covariates[0]?.length ?? 0), distribution);
};

functionRegistry.register({
  name: "SURVREG",
  handler: survregHandler,
  minArgs: 3,
  maxArgs: 5,
  category: "Statistical",
  spills: true,
  description:
    'The parametric accelerated failure time regression log T = x·β + β₀ + σ·W lifelines fits for durations, events 1 (the event) or 0 (censored) and a row of covariates per subject: distribution "weibull" (the default, WeibullAFTFitter), "lognormal" or "loglogistic"; part "summary" (the default) spills per covariate, the intercept and the shape (log(rho), log(sigma) or log(beta)) the coefficient, standard error, z, p and 95% interval, then the log-likelihood and AIC; part "predict" each row\'s median survival time (blank where a covariate is blank, so a row without a duration is predicted too); a subject with a blank cell is left out of the fit; a duration of 0 is #NUM!, no event #DIV/0!, a fit that does not settle #NUM! (not an Excel function)',
  examples: ['SURVREG(B2:B400, C2:C400, E2:G400, "weibull")', 'SURVREG(B2:B400, C2:C400, E2:G400, "lognormal", "predict")'],
});
