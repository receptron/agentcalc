/**
 * MNLOGIT, MNLOGIT.PREDICT and ORDLOGIT: not Excel or Google Sheets functions; statsmodels' multinomial
 * logit (`MNLogit(y, add_constant(X)).fit()`) and ordered logit or probit (`OrderedModel(y, X, distr)`)
 * over a class label per observation. The data are read in class-data-math.ts; the fits live in
 * mnlogit-math.ts and ordlogit-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { blocksWithoutHeader, classData, orderedCodes, pointsOf, sortedCodes, type ClassData, type Coded } from "./class-data-math";
import {
  classProbabilities,
  fitMultinomial,
  multinomialCoefficients,
  multinomialSummary,
  type ClassDesign,
  type MultinomialFit,
  type Names,
} from "./mnlogit-math";
import { defaultNames } from "./ols-math";
import { fitOrdinal, LINK_NAMES, ordinalSummary } from "./ordlogit-math";
import { booleanArg, cellBlock, isLeftOut } from "./table-args";
import { blockKeptCells } from "./cellBlock";
import { wordArg } from "./wordArg";
import { rowColumnExponents, scaledRow } from "./pairScale";

type Read<T> = T | SpreadsheetError;

const MNLOGIT_PARTS = ["summary", "coef"] as const;

/** The observations of known_y and known_x (index 0 and 1), the first cells names when has_header; the variables'
 *  names are read only for an answer, after the fit, since a header past the sheet may run the reference's length. */
function readClasses(
  args: string[],
  context: FunctionContext,
  headerAt: number | null,
): Read<{ data: ClassData; yName: CellValue; variables: () => CellValue[] }> {
  const hasHeader = headerAt === null ? false : booleanArg(args, context, headerAt);
  if (isSpreadsheetErrorValue(hasHeader)) return hasHeader;
  const [y, x] = [cellBlock(args, context, 0), cellBlock(args, context, 1)];
  const read = hasHeader ? blocksWithoutHeader(y, x) : { y, x, yName: "", names: null };
  const names = read.names;
  const data = classData(read.y, read.x);
  if (isSpreadsheetErrorValue(data)) return data;
  return { data, yName: read.yName, variables: () => (names ? names() : defaultNames(data.rows[0]?.length ?? 0)) };
}

/** The design over coded data, each x column worked at a power of two near 1, a constant first when asked; #DIV/0!
 *  for a single class. */
function designOf(data: ClassData, coded: Coded, withConstant: boolean): Read<ClassDesign> {
  if (coded.classes.length < 2) return DIV_ZERO_ERROR;
  const xExponents = rowColumnExponents(data.rows);
  const exponents = withConstant ? [0, ...xExponents] : xExponents;
  return { codes: coded.codes, classes: coded.classes.length, design: data.rows.map((row) => designRow(row, xExponents, withConstant)), exponents };
}

/** One observation's design row: its x values divided by their columns' powers of two, a 1 first when asked. */
const designRow = (row: readonly number[], xExponents: readonly number[], withConstant: boolean): number[] => {
  const scaled = scaledRow(row, xExponents);
  return withConstant ? [1, ...scaled] : scaled;
};

interface Multinomial {
  data: ClassData;
  design: ClassDesign;
  fit: MultinomialFit;
  names: Names;
}

function multinomial(args: string[], context: FunctionContext, headerAt: number | null): Read<Multinomial> {
  const read = readClasses(args, context, headerAt);
  if (isSpreadsheetErrorValue(read)) return read;
  const coded = sortedCodes(read.data.labels);
  const design = designOf(read.data, coded, true);
  if (isSpreadsheetErrorValue(design)) return design;
  const fit = fitMultinomial(design);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return { data: read.data, design, fit, names: { yName: read.yName, classes: coded.classes, variables: read.variables() } };
}

// MNLOGIT(known_y, known_x, [has_header], [part])
const multinomialHandler: FunctionHandler = (args, context) => {
  const part = wordArg(args, context, 3, MNLOGIT_PARTS, "summary");
  if (isSpreadsheetErrorValue(part)) return part;
  const model = multinomial(args, context, 2);
  if (isSpreadsheetErrorValue(model)) return model;
  return part === "coef" ? multinomialCoefficients(model.fit, model.design, model.names) : multinomialSummary(model.fit, model.design, model.names);
};

// MNLOGIT.PREDICT(known_y, known_x, [new_x]): a header row of the classes, then each point's probabilities.
const multinomialPredictHandler: FunctionHandler = (args, context) => {
  const model = multinomial(args, context, null);
  if (isSpreadsheetErrorValue(model)) return model;
  const variables = model.data.rows[0]?.length ?? 0;
  const points = isLeftOut(args, 2) ? model.data.rows : pointsOf(cellBlock(args, context, 2), variables, model.data.byRows);
  if (isSpreadsheetErrorValue(points)) return points;
  return [model.names.classes, ...points.map((point) => classProbabilities(model.fit, designRow(point, model.design.exponents.slice(1), true)))];
};

// ORDLOGIT(known_y, known_x, [distr], [has_header], [order])
const ordinalHandler: FunctionHandler = (args, context) => {
  const link = wordArg(args, context, 2, LINK_NAMES, "logit");
  if (isSpreadsheetErrorValue(link)) return link;
  const read = readClasses(args, context, 3);
  if (isSpreadsheetErrorValue(read)) return read;
  const coded = orderedCodes(read.data.labels, isLeftOut(args, 4) ? null : blockKeptCells(cellBlock(args, context, 4)));
  if (isSpreadsheetErrorValue(coded)) return coded;
  const design = designOf(read.data, coded, false);
  if (isSpreadsheetErrorValue(design)) return design;
  const fit = fitOrdinal(design, link);
  return isSpreadsheetErrorValue(fit) ? fit : ordinalSummary(fit, design, { yName: read.yName, classes: coded.classes, variables: read.variables() });
};

[
  {
    name: "MNLOGIT",
    handler: multinomialHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'The multinomial logistic regression statsmodels\' MNLogit gives over a constant and known_x for a class label per observation (numbers or text, sorted as SORT sorts them, the first the reference): per other class a block headed y=class of each coefficient with its standard error, z, p and 95% interval, then the pseudo r², log-likelihood, LL-Null, LLR p-value, observations and degrees of freedom; part "coef" spills the coefficients alone, a column per class; a row with a blank cell is left out; one class is #DIV/0!, separated data #NUM!; spills (not an Excel function)',
    examples: ["MNLOGIT(B2:B100, C2:E100)", 'MNLOGIT(B1:B100, C1:E100, TRUE, "coef")'],
  },
  {
    name: "MNLOGIT.PREDICT",
    handler: multinomialPredictHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "Each class's probability under the multinomial logistic regression of known_y on known_x, at each new x (the known x when new_x is left out): a header row of the classes in order, then a row per point; spills (not an Excel function)",
    examples: ["MNLOGIT.PREDICT(B2:B100, C2:E100, C101:E110)"],
  },
  {
    name: "ORDLOGIT",
    handler: ordinalHandler,
    minArgs: 2,
    maxArgs: 5,
    description:
      'The ordered logit (distr "logit", the default) or probit ("probit") statsmodels\' OrderedModel gives for an ordinal known_y on known_x, with no constant: each x coefficient, then the thresholds as statsmodels parameterises them (the first cut point, then the logarithm of each increment, named lower/upper class), each with its standard error, z, p and 95% interval, then the pseudo r², log-likelihood, LL-Null, LLR p-value, observations and degrees of freedom; numbers are ordered as numbers, text needs the classes in order as order; a row with a blank cell is left out; one class is #DIV/0!, separated data #NUM!; spills (not an Excel function)',
    examples: ["ORDLOGIT(B2:B100, C2:D100)", 'ORDLOGIT(B1:B100, C1:D100, "probit", TRUE, {"low","mid","high"})'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
