// OLS's and WLS's cluster-robust and HAC (Newey-West) covariances, which Excel does not have. Checked
// against statsmodels (fixtures/cluster-hac-reference.json, from tests/tools/generate_cluster_hac_reference.py),
// the argument rules both ways, the pure rules, and generated properties. Generated cases print their
// seed; rerun one with CLUSTER_HAC_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases, type SummaryCase } from "./summaryTable.ts";
import { scoreCovariance } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { clusterGroups, covarianceSpec } from "../../src/engine/functions/covariance-spec-math.ts";
import { robustCovariance } from "../../src/engine/functions/robust-covariance-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const cases = summaryCases("cluster-hac-reference.json");
const casesWith = (text: string): SummaryCase[] => cases.filter(({ formula }) => formula.includes(text));

describe("against statsmodels", () => {
  it("answers OLS's and WLS's cluster, HAC and WLS's HC summaries for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers OLS and WLS, cluster, HAC with and without the correction, WLS's HC types, no constant, a collinear column and headers", () => {
    ["=OLS(", "=WLS(", '"cluster"', '"HAC:0"', ",TRUE)", ",FALSE,FALSE,", ",TRUE,TRUE,"].forEach((text) => assert.ok(casesWith(text).length > 0, text));
    assert.ok(cases.some(({ formula }) => /^=OLS\(.*"HAC:\d+"\)$/.test(formula)));
    assert.ok(cases.some(({ formula }) => /^=WLS\(.*"HC\d"\)$/.test(formula)));
    assert.ok(cases.some(({ expected }) => expected.some((row) => row[3] === "#N/A")));
    assert.ok(cases.some(({ expected }) => expected.some((row) => row[0] === "F-statistic" && row[1] === "#NUM!")));
  });
});

const ISSUE = [1.1, 2.3, 2.8, 4.5, 4.9, 6.8, 6.9, 9.6].map((y, index) => [y, index + 1, ["a", "a", "b", "b", "c", "c", "d", "d"][index] ?? ""]);
const labelled = (table: CellValue[][], label: string): CellValue[] => table.find((row) => row[0] === label) ?? [];
const only = (error: { code: string }): CellValue[][] => [[error.code]];

describe("cov_type's words and the argument after it", () => {
  it("heads the statistic z for cluster and HAC, and keeps t for nonrobust and HC", () => {
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"Cluster",C1:C8)', ISSUE)[0]?.slice(3, 5), ["z", "P>|z|"]);
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"hac:2")', ISSUE)[0]?.slice(3, 5), ["z", "P>|z|"]);
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HC1")', ISSUE)[0]?.slice(3, 5), ["t", "P>|t|"]);
  });

  it("reads cluster labels as UNIQUE compares them: text without regard to case", () => {
    const mixed = ISSUE.map((row, index) => [row[0] ?? 0, row[1] ?? 0, index % 2 === 0 ? String(row[2]).toUpperCase() : (row[2] ?? "")]);
    assert.deepEqual(
      spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C8)', mixed),
      spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C8)', ISSUE),
    );
  });

  it("is #VALUE! for cluster without groups, an empty label, HAC without a lag or with one that is not whole", () => {
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster")', ISSUE), only(VALUE_ERROR));
    const gap = ISSUE.map((row, index) => (index === 3 ? [row[0] ?? 0, row[1] ?? 0] : row));
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C8)', gap), only(VALUE_ERROR));
    ['"HAC"', '"HAC:"', '"HAC:1.5"', '"HAC:x"', '"HAC: 2"'].forEach((word) =>
      assert.deepEqual(spilledBeside(`=OLS(A1:A8,B1:B8,TRUE,FALSE,${word})`, ISSUE), only(VALUE_ERROR), word),
    );
  });

  it("is #VALUE! for an argument after a type that takes none, and for a use_correction that is not a flag", () => {
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HC1",C1:C8)', ISSUE), only(VALUE_ERROR));
    assert.deepEqual(spilledBeside("=OLS(A1:A8,B1:B8,TRUE,FALSE,,TRUE)", ISSUE), only(VALUE_ERROR));
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HAC:1","x")', ISSUE), only(VALUE_ERROR));
  });

  it("is #DIV/0! for one cluster and #N/A for a group range of another shape", () => {
    const one = ISSUE.map((row) => [row[0] ?? 0, row[1] ?? 0, "g"]);
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C8)', one), only(DIV_ZERO_ERROR));
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C7)', ISSUE), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",B1:C8)', ISSUE), [["#N/A"]]);
  });

  it("passes a group label's error through", () => {
    const failed = ISSUE.map((row, index) => (index === 2 ? [row[0] ?? 0, row[1] ?? 0, "=1/0"] : row));
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"cluster",C1:C8)', failed), only(DIV_ZERO_ERROR));
  });

  it("is #NUM! for maxlags negative or at least n, and answers n − 1", () => {
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HAC:-1")', ISSUE), only(NUM_ERROR));
    assert.deepEqual(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HAC:8")', ISSUE), only(NUM_ERROR));
    assert.equal(typeof labelled(spilledBeside('=OLS(A1:A8,B1:B8,TRUE,FALSE,"HAC:7")', ISSUE), "x1")[2], "number");
  });

  it("reads WLS's cov_type after summary, as OLS reads it, and keeps summary FALSE's short table", () => {
    const rows = ISSUE.map((row, index) => row.concat(index + 1));
    const table = spilledBeside('=WLS(A1:A8,B1:B8,D1:D8,TRUE,FALSE,FALSE,"cluster",C1:C8)', rows);
    assert.equal(table.length, 3);
    assert.equal(table[0]?.[3], "z");
    assert.deepEqual(spilledBeside('=WLS(A1:A8,B1:B8,D1:D8,TRUE,FALSE,TRUE,"HC9")', rows), only(VALUE_ERROR));
  });
});

describe("the pure rules", () => {
  it("covarianceSpec reads each word in any case, a negative lag #NUM! and anything else #VALUE!", () => {
    assert.deepEqual(covarianceSpec("HC2"), { kind: "classic", type: "hc2" });
    assert.deepEqual(covarianceSpec("CLUSTER"), { kind: "cluster" });
    assert.deepEqual(covarianceSpec("Hac:12"), { kind: "hac", maxLags: 12 });
    assert.deepEqual(covarianceSpec("hac:-3"), NUM_ERROR);
    ["", "hac", "hac:", "hac:2.0", "hac:+2", "clusters", " hc1"].forEach((word) => assert.deepEqual(covarianceSpec(word), VALUE_ERROR, word));
  });

  it("clusterGroups numbers groups in first-seen order, text without case; an error passes, a blank is #VALUE!", () => {
    assert.deepEqual(clusterGroups(["b", 1, "B", true, 1, "a"]), { groups: [0, 1, 0, 2, 1, 3], count: 4 });
    assert.deepEqual(clusterGroups([]), { groups: [], count: 0 });
    assert.deepEqual(clusterGroups(["a", NUM_ERROR, "b"]), NUM_ERROR);
    assert.deepEqual(clusterGroups(["a", "", "b"]), VALUE_ERROR);
    assert.deepEqual(clusterGroups(["a", "  ", "A"]), { groups: [0, 1, 0], count: 2 });
  });

  it("scoreCovariance is #DIV/0! for one group, #NUM! for maxlags ≥ n or no residual degrees of freedom", () => {
    const design = [
      [1, 1, 1, 1],
      [1, 2, 3, 5],
    ];
    const residuals = [0.5, -1, 0.25, 0.25];
    assert.deepEqual(scoreCovariance(design, residuals, true, { kind: "cluster", groups: [0, 0, 0, 0], count: 1 }), DIV_ZERO_ERROR);
    assert.deepEqual(scoreCovariance(design, residuals, true, { kind: "hac", maxLags: 4, corrected: false }), NUM_ERROR);
    assert.deepEqual(scoreCovariance([design[0] ?? []], [], true, { kind: "hac", maxLags: 0, corrected: false }), NUM_ERROR);
  });
});

const baseSeed = Number(process.env["CLUSTER_HAC_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const TOLERANCE = 1e-9;

/** A design with a constant and one to three x columns, residuals orthogonal enough not to matter. */
function generated(random: Random): { design: number[][]; residuals: number[] } {
  const width = 1 + Math.floor(random() * 3);
  const size = width + 3 + Math.floor(random() * 25);
  const column = (): number[] => Array.from({ length: size }, () => Math.round((random() * 60 - 20) * 10) / 10);
  return { design: [Array.from({ length: size }, () => 1), ...Array.from({ length: width }, column)], residuals: column() };
}

/** Two covariances agree entry by entry, to TOLERANCE of the largest entry. */
const expectClose = (actual: unknown, expected: unknown, label: string): void => {
  assert.ok(Array.isArray(actual) && Array.isArray(expected), label);
  const rows: number[][] = expected.map((row: unknown) => (Array.isArray(row) ? row.map(Number) : []));
  const scale = Math.max(...rows.flat().map(Math.abs));
  rows.forEach((row, j) =>
    row.forEach((value, l) => {
      const got: unknown = actual[j]?.[l];
      assert.ok(isClose(got, value, TOLERANCE, TOLERANCE * scale), `${label} [${j},${l}]: ${String(got)} vs ${value}`);
    }),
  );
};

describe(`generated data (seed ${baseSeed}; rerun with CLUSTER_HAC_SEED=${baseSeed})`, () => {
  it("cluster with every observation its own group is HC1; HAC with maxlags 0 is HC0, and HC1 when corrected", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach((_, index) => {
      const { design, residuals } = generated(random);
      const own = residuals.map((_r, row) => row);
      const [hc0, hc1] = [robustCovariance(design, residuals, true, "hc0"), robustCovariance(design, residuals, true, "hc1")];
      expectClose(scoreCovariance(design, residuals, true, { kind: "cluster", groups: own, count: own.length }), hc1, `case ${index} cluster`);
      expectClose(scoreCovariance(design, residuals, true, { kind: "hac", maxLags: 0, corrected: false }), hc0, `case ${index} hac`);
      expectClose(scoreCovariance(design, residuals, true, { kind: "hac", maxLags: 0, corrected: true }), hc1, `case ${index} hac corrected`);
    });
  });

  it("relabelling or reordering the clusters does not change the covariance, and the matrix is symmetric", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach((_, index) => {
      const { design, residuals } = generated(random);
      const count = 2 + Math.floor(random() * 4);
      const groups = residuals.map((_r, row) => (row < count ? row : Math.floor(random() * count)));
      const relabelled = groups.map((group) => count - 1 - group);
      const base = scoreCovariance(design, residuals, true, { kind: "cluster", groups, count });
      expectClose(scoreCovariance(design, residuals, true, { kind: "cluster", groups: relabelled, count }), base, `case ${index} relabel`);
      expectClose(Array.isArray(base) ? base.map((row, j) => row.map((_v, l) => base[l]?.[j] ?? 0)) : base, base, `case ${index} symmetric`);
    });
  });
});
