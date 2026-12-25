/**
 * COXPH and COXPH.PREDICT: not Excel or Google Sheets functions; statsmodels' Cox proportional hazards
 * regression (`PHReg(durations, X, status=events, ties, strata).fit()`), its hazard ratios and its
 * survival curves. Durations and events are read as KAPLANMEIER reads them; the rules live in
 * cox-subjects.ts and cox-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { CALC_ERROR, DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { pointsOf } from "./class-data-math";
import { coxSummary, fitCox, hazardRatio, survivalCurves, TIES, type CoxFit, type CoxSubject } from "./cox-math";
import { coxSubjects, subjectsAtRisk } from "./cox-subjects";
import { defaultNames } from "./ols-math";
import { finiteOrDivZero } from "./tested-coefficients-math";
import { booleanArg, cellBlock, cellGridUnlessOversized, isLeftOut } from "./table-args";
import { blockRow, blockShape, blockWithout } from "./cellBlock";
import { columnArg } from "./survival";
import { readerOf, type SubjectColumn } from "./survival-subjects";
import { wordArg } from "./wordArg";
import { rowColumnExponents, scaledRow } from "./pairScale";

type Read<T> = T | SpreadsheetError;

const [DURATIONS_AT, EVENTS_AT, COVARIATES_AT] = [0, 1, 2];
const PREDICT_PARTS = ["hazard_ratio", "survival"] as const;

/** A fit over the subjects in some risk set, each covariate divided by its column's power of two near 1, so it does
 *  not depend on the covariates' units; `exponents` are those powers. `subjects` are those the fit and baseline read;
 *  `counted` are every subject read, for the summary's counts. */
interface CoxModel {
  subjects: CoxSubject[];
  counted: CoxSubject[];
  fit: CoxFit;
  names: CellValue[];
  yName: CellValue;
  exponents: number[];
}

/** The subjects in some risk set, scaled: the others add nothing to the partial likelihood or the baseline, and a
 *  covariate of theirs far from the rest would set its column's power or overflow its centring. */
function scaledSubjects(subjects: readonly CoxSubject[]): { subjects: CoxSubject[]; exponents: number[] } {
  const atRisk = subjectsAtRisk(subjects);
  const exponents = rowColumnExponents(atRisk.map((subject) => subject.x));
  return { subjects: atRisk.map((subject) => ({ ...subject, x: scaledRow(subject.x, exponents) })), exponents };
}

/** The subjects of the arguments, the first cell of each a name under a header, strata at `strataAt`. */
function subjectsOf(
  args: string[],
  context: FunctionContext,
  hasHeader: boolean,
  strataAt: number | null,
): Read<{ subjects: CoxSubject[]; names: CellValue[]; yName: CellValue }> {
  const column = (at: number): SubjectColumn => columnArg(args, context, at, hasHeader);
  const covariates = cellGridUnlessOversized(args, context, COVARIATES_AT);
  const strata = strataAt === null || isLeftOut(args, strataAt) ? null : column(strataAt);
  const subjects = coxSubjects(column(DURATIONS_AT), column(EVENTS_AT), blockWithout(covariates, hasHeader ? 1 : 0, 0), strata);
  if (isSpreadsheetErrorValue(subjects)) return subjects;
  const names = hasHeader ? blockRow(covariates, 0) : defaultNames(blockShape(covariates).width);
  return { subjects, names, yName: hasHeader ? readerOf(columnArg(args, context, DURATIONS_AT, false))(0) : "" };
}

/** The fit over the subjects, ties read after the data so that a data error comes first: #DIV/0! without an
 *  event, #NUM! where it does not settle. */
function modelOf(args: string[], context: FunctionContext, hasHeader: boolean, strataAt: number | null, tiesAt: number | null): Read<CoxModel> {
  const read = subjectsOf(args, context, hasHeader, strataAt);
  if (isSpreadsheetErrorValue(read)) return read;
  const ties = tiesAt === null ? "breslow" : wordArg(args, context, tiesAt, TIES, "breslow");
  if (isSpreadsheetErrorValue(ties)) return ties;
  if (!read.subjects.some((subject) => subject.event)) return DIV_ZERO_ERROR;
  const { subjects, exponents } = scaledSubjects(read.subjects);
  const fit = fitCox(subjects, ties);
  return isSpreadsheetErrorValue(fit) ? fit : { ...read, subjects, counted: read.subjects, fit, exponents };
}

// COXPH(durations, events, covariates, [ties], [has_header], [strata])
const coxHandler: FunctionHandler = (args, context) => {
  const hasHeader = booleanArg(args, context, 4);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const model = modelOf(args, context, hasHeader, 5, 3);
  return isSpreadsheetErrorValue(model) ? model : coxSummary(model.fit, model.counted, model.names, model.yName, model.exponents);
};

/** Each point's survival at each event time: a header of "time" and the points' numbers, then a row per time. */
function survivalTable(model: CoxModel, points: number[][]): CellValue[][] {
  const { times, rows } = survivalCurves(model.fit, model.subjects, points, model.exponents);
  const header: CellValue[] = ["time", ...points.map((_, at) => at + 1)];
  return [header, ...times.map((time, k): CellValue[] => [time].concat(rows[k] ?? []))];
}

// COXPH.PREDICT(durations, events, covariates, new_covariates, [part])
const predictHandler: FunctionHandler = (args, context) => {
  const model = modelOf(args, context, false, null, null);
  if (isSpreadsheetErrorValue(model)) return model;
  const read = pointsOf(cellBlock(args, context, 3), model.names.length, false);
  if (isSpreadsheetErrorValue(read)) return read;
  if (read.length === 0) return CALC_ERROR;
  const part = wordArg(args, context, 4, PREDICT_PARTS, "hazard_ratio");
  if (isSpreadsheetErrorValue(part)) return part;
  return part === "survival" ? survivalTable(model, read) : read.map((point) => [finiteOrDivZero(hazardRatio(model.fit, point, model.exponents))]);
};

[
  {
    name: "COXPH",
    handler: coxHandler,
    minArgs: 3,
    maxArgs: 6,
    description:
      'The Cox proportional hazards regression statsmodels\' PHReg gives for durations, events 1 (the event) or 0 (censored) and a row of covariates per subject: per covariate the coefficient, the hazard ratio, its standard error, z, p and the 95% interval for the ratio, then the log partial likelihood, its value with no covariates, the likelihood-ratio chi² and p, the observations and the events; ties "breslow" (the default) or "efron"; strata gives each stratum its own baseline; a subject with a blank cell is left out; no event is #DIV/0!, a covariate that orders the events #NUM!; spills (not an Excel function)',
    examples: ["COXPH(B2:B200, C2:C200, D2:F200)", 'COXPH(B1:B200, C1:C200, D1:F200, "efron", TRUE)'],
  },
  {
    name: "COXPH.PREDICT",
    handler: predictHandler,
    minArgs: 4,
    maxArgs: 5,
    description:
      'At each row of new_covariates, the hazard ratio e^(x·β) the Cox regression of the durations, events and covariates gives (part "hazard_ratio", the default, as statsmodels\' predict), or part "survival": a header of "time" and the rows\' numbers, then the survival at each event time from Breslow\'s baseline as statsmodels\' baseline_cumulative_hazard gives it; spills (not an Excel function)',
    examples: ["COXPH.PREDICT(B2:B200, C2:C200, D2:F200, D201:F205)", 'COXPH.PREDICT(B2:B200, C2:C200, D2:F200, {1,0,2}, "survival")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
