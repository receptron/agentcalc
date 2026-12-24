// DID against the samples tests/tools/generate_did_reference.py drew and asked pyfixest's feols about: difference in
// differences and common-adoption event studies, with 0 to 3 covariates, iid and CRV1 errors. Numbers at a relative 1e-9.

import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { agreesWithPandas, assertTableAgrees, describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface DidCase {
  ys: number[];
  treated: number[];
  post: number[];
  xs: number[][];
  groups: string[];
  event_time: number[] | null;
  clusters: number;
  iid: number[][];
  cluster: number[][];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isTable = (value: unknown): value is number[][] => Array.isArray(value) && value.every(isNumberList);

const isDidCase = (value: unknown): value is DidCase =>
  isRecord(value) &&
  ["ys", "treated", "post"].every((key) => isNumberList(value[key])) &&
  isTable(value["xs"]) &&
  Array.isArray(value["groups"]) &&
  value["groups"].every((label) => typeof label === "string") &&
  (value["event_time"] === null || isNumberList(value["event_time"])) &&
  typeof value["clusters"] === "number" &&
  isTable(value["iid"]) &&
  isTable(value["cluster"]);

const reference = pandasReference("did-reference.json", isDidCase);

const HEADER = ["", "coef", "std err", "t", "P>|t|", "[0.025", "0.975]"];
const BLANKS = ["", "", "", "", ""];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** y, treated, post, the cluster label and the relative period, then the covariates from column F. */
const sheetOf = (each: DidCase): StoredCellValue[][] =>
  each.ys.map((y, at) => [y, each.treated[at] ?? "", each.post[at] ?? "", each.groups[at] ?? "", each.event_time?.[at] ?? "", ...(each.xs[at] ?? [])]);

function namesOf(each: DidCase): string[] {
  const covariates = (each.xs[0] ?? []).map((_, j) => `x${j + 1}`);
  if (each.event_time === null) return ["const", "treated", "post", "treated:post", ...covariates];
  const periods = [...new Set(each.event_time)].filter((k) => k !== -1).sort((a, b) => a - b);
  return ["const", "treated", ...periods.map((k) => `event_time=${k}`), ...periods.map((k) => `treated:event_time=${k}`), ...covariates];
}

function formulaOf(each: DidCase, clustered: boolean): string {
  const n = each.ys.length;
  const width = each.xs[0]?.length ?? 0;
  const covariates = width === 0 ? "" : `F1:${LETTERS[4 + width] ?? ""}${n}`;
  const cluster = clustered ? `D1:D${n}` : "";
  const eventTime = each.event_time === null ? "" : `,E1:E${n}`;
  return `=DID(A1:A${n},B1:B${n},C1:C${n},${covariates},${cluster}${eventTime})`;
}

function expectedOf(each: DidCase, clustered: boolean): CellValue[][] {
  const rows = (clustered ? each.cluster : each.iid).map((row, r): CellValue[] => [namesOf(each)[r] ?? "", ...row]);
  const k = rows.length;
  const tail: CellValue[][] = [
    ["No. Observations", each.ys.length, ...BLANKS],
    ["Df Residuals", each.ys.length - k, ...BLANKS],
  ];
  return [HEADER, ...rows, ...tail, ...(clustered ? [["No. Clusters", each.clusters, ...BLANKS]] : [])];
}

describeReference(
  "DID against pyfixest's feols",
  reference,
  (each) => `${each.ys.length} rows, ${each.xs[0]?.length ?? 0} covariates, ${each.event_time === null ? "2x2" : "event study"}`,
  (each) =>
    [false, true].forEach((clustered) =>
      assertTableAgrees(spilledBeside(formulaOf(each, clustered), sheetOf(each)), expectedOf(each, clustered), agreesWithPandas),
    ),
);
