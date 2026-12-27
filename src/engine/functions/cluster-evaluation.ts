/**
 * CLUSTER.SCORE and CLUSTER.AGREEMENT: not Excel or Sheets functions; scikit-learn's clustering evaluation
 * scores. The rules live in label-classes-math.ts, cluster-internal-scores-math.ts, cluster-score-table-math.ts
 * and cluster-agreement-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { AGREEMENT_METRICS, agreementScore, AVERAGE_METHODS } from "./cluster-agreement-math";
import { CLUSTER_SCORES, clusterScore, labelledCompleteRows } from "./cluster-score-table-math";
import { blockKeptCompleteRows } from "./cellBlock";
import { oversizedCells } from "./pairSides";
import { denseCells, type SparseCells } from "../sparseCells";
import { labelClasses } from "./label-classes-math";
import { labelsOf } from "./metric-pairs-math";
import { metricPairsArg } from "./metricPairsArg";
import { metricArg } from "./metric-arg";
import { cellGrid, cellGridUnlessOversized } from "./table-args";
import { wordArg } from "./wordArg";

const METRIC_AT = 2;
const OPTION_AT = 3;

/** The labels in reading order, or the stored cells of a labelling too large to lay out. */
function labelCells(args: string[], context: FunctionContext): SparseCells {
  const stored = oversizedCells(requiredArg(context, args, 1), context);
  return stored ?? denseCells(cellGrid(args, context, 1).flat());
}

// CLUSTER.SCORE(data, labels, [metric], [distance])
const scoreHandler: FunctionHandler = (args, context) => {
  const score = wordArg(args, context, METRIC_AT, CLUSTER_SCORES, "silhouette");
  if (isSpreadsheetErrorValue(score)) return score;
  const metric = metricArg(args, context, OPTION_AT);
  if (isSpreadsheetErrorValue(metric)) return metric;
  const paired = labelledCompleteRows(blockKeptCompleteRows(cellGridUnlessOversized(args, context, 0)), labelCells(args, context));
  return isSpreadsheetErrorValue(paired) ? paired : clusterScore(paired, score, metric);
};

// CLUSTER.AGREEMENT(labels_true, labels_pred, [metric], [average_method])
const agreementHandler: FunctionHandler = (args, context) => {
  const metric = wordArg(args, context, METRIC_AT, AGREEMENT_METRICS, "ari");
  if (isSpreadsheetErrorValue(metric)) return metric;
  const average = wordArg(args, context, OPTION_AT, AVERAGE_METHODS, "arithmetic");
  if (isSpreadsheetErrorValue(average)) return average;
  const pairs = metricPairsArg(args, context);
  if (isSpreadsheetErrorValue(pairs)) return pairs;
  const truth = labelsOf(pairs.actual);
  if (isSpreadsheetErrorValue(truth)) return truth;
  const predicted = labelsOf(pairs.predicted);
  return isSpreadsheetErrorValue(predicted) ? predicted : finiteOrNum(agreementScore(labelClasses(truth), labelClasses(predicted), metric, average));
};

const LABELS_NOTE = "labels are numbers or text (TRUE/FALSE as 1/0, text alike without regard to case), DBSCAN's −1 one more cluster";

functionRegistry.register({
  name: "CLUSTER.SCORE",
  handler: scoreHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Statistical",
  spills: true,
  description: `scikit-learn's internal clustering scores of data and a label per row (labels of another length #N/A), over the rows holding a number in every column and a label: "silhouette" (the default, silhouette_score), "silhouette_samples" (a column beside the rows, blank for a row left out), "calinski_harabasz" or "davies_bouldin"; distance as the clustering functions read it, silhouette only (another is #VALUE! for the others); ${LABELS_NOTE}; one cluster, or as many as rows, is #DIV/0! (not an Excel function)`,
  examples: ['CLUSTER.SCORE(B2:D200, KMEANS(B2:D200, 3), "silhouette")', 'CLUSTER.SCORE(B2:C100, E2:E100, "davies_bouldin")'],
});

functionRegistry.register({
  name: "CLUSTER.AGREEMENT",
  handler: agreementHandler,
  minArgs: 2,
  maxArgs: 4,
  category: "Statistical",
  description: `scikit-learn's agreement of two labellings paired by position (different lengths #N/A, a pair with a blank left out): "ari" (the default, adjusted_rand_score), "nmi" (normalized_mutual_info_score, average_method "arithmetic", "geometric", "min" or "max"), "mi" (mutual_info_score, in nats), "homogeneity", "completeness" or "v_measure"; ${LABELS_NOTE} (not an Excel function)`,
  examples: ['CLUSTER.AGREEMENT(E2:E200, F2:F200, "ari")', 'CLUSTER.AGREEMENT(E2:E200, F2:F200, "nmi", "geometric")'],
});
