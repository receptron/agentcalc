// OLS's exact scores refit the design and y as given, each read at the power of two its fit scaled it by, as WLS's do
// (#662): a value the scaling would underflow still moves the scores, so OLS answers what WLS with unit weights does.
// Generated cases print their seed; rerun one with OLS_GIVEN_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const SEED = Number(process.env["OLS_GIVEN_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
// y's large pair puts its scale at 2^600, past which the small pair underflows to 0.
const LARGE = 2 ** 600;
const SMALL = 2 ** -600;
const COV_TYPES = ['"HC0"', '"HC1"', '"HC2"', '"HC3"', '"HAC:1"', '"cluster",E1:E4'];
// Generated rows: entries at powers of two far apart, so the fit's scaling underflows some.
const ROWS = 6;
const POWERS = [-700, -300, 0, 300, 700];
const ENTRY_RANGE = 9;

// Identical clusters, so every cluster's score is exactly 0; covariates far above 1 that the fit's scaling reads as 1.
const [BUDGET_CLUSTERS, BUDGET_PER_CLUSTER, BUDGET_COVARIATES, BUDGET_MODULUS] = [32, 32, 20, 17];
const BUDGET_SCALE = 2 ** 200;
const COLUMN_A = 65;

const columnName = (index: number): string => String.fromCharCode(COLUMN_A + index);

/** y, treated, post, the covariates and the cluster of each row. */
const budgetRows = (): number[][] =>
  Array.from({ length: BUDGET_CLUSTERS * BUDGET_PER_CLUSTER }, (_, i) => {
    const r = i % BUDGET_PER_CLUSTER;
    const covariates = Array.from({ length: BUDGET_COVARIATES }, (_, j) => (r === j ? BUDGET_SCALE : 0));
    return [(r * r) % BUDGET_MODULUS, r % 2, Math.floor(r / 2) % 2, ...covariates, Math.floor(i / BUDGET_PER_CLUSTER)];
  });

// Identical clusters sized so OLS's exact scores sit just inside the budget: a unit weight must not tip WLS past it.
const [BOUNDARY_CLUSTERS, BOUNDARY_AMPLITUDE] = [237, 2050];

/** y, treated, post, their product, the covariates at the boundary's amplitude, the cluster and a unit weight. */
const boundaryRows = (): number[][] =>
  Array.from({ length: BOUNDARY_CLUSTERS * BUDGET_PER_CLUSTER }, (_, i) => {
    const r = i % BUDGET_PER_CLUSTER;
    const [treated, post] = [r % 2, Math.floor(r / 2) % 2];
    const covariates = Array.from({ length: BUDGET_COVARIATES }, (_, j) => (r === j ? BOUNDARY_AMPLITUDE : 0));
    return [(r * r) % BUDGET_MODULUS, treated, post, treated * post, ...covariates, Math.floor(i / BUDGET_PER_CLUSTER), 1];
  });

const issueRows = (): number[][] => [
  [LARGE, 1, 1, 1, 0],
  [-LARGE, 1, 1, 1, 0],
  [SMALL, 1, -1, 1, 1],
  [2 * SMALL, 1, -1, 1, 1],
];

const entry = (random: Random): number => (Math.floor(random() * ENTRY_RANGE) - Math.floor(ENTRY_RANGE / 2)) * 2 ** pick(random, POWERS);

/** The coefficient rows' standard errors and the F, as OLS and as WLS with unit weights answer them. */
function bothFits(rows: readonly (readonly number[])[], covType: string): [unknown, unknown] {
  const n = rows.length;
  const picked = (formula: string): unknown =>
    spilledBeside(
      formula,
      rows.map((row) => [...row]),
    )
      .filter((row) => ["x1", "x2", "F-statistic"].includes(String(row[0])))
      .map((row) => row.slice(0, 3));
  return [picked(`=OLS(A1:A${n},B1:C${n},FALSE,FALSE,${covType})`), picked(`=WLS(A1:A${n},B1:C${n},D1:D${n},FALSE,FALSE,TRUE,${covType})`)];
}

describe("OLS's exact scores from the data as given (#662)", () => {
  it("answers the robust F of y whose small values the fit's scaling underflows, as WLS does", () => {
    const f = spilledBeside('=OLS(A1:A4,B1:C4,FALSE,FALSE,"HC0")', issueRows()).find((row) => row[0] === "F-statistic")?.[1];
    assert.equal(f, 9);
    COV_TYPES.forEach((covType) => {
      const [ols, wls] = bothFits(issueRows(), covType);
      assert.deepEqual(ols, wls, covType);
    });
  });

  it("answers the robust F of an x whose small values the fit's scaling underflows, as WLS does", () => {
    const rows = [
      [0, LARGE, 1],
      [0, LARGE, 1],
      [1, SMALL, 1],
      [1, 2 * SMALL, 1],
    ];
    const fOf = (formula: string): unknown => spilledBeside(formula, rows).find((row) => row[0] === "F-statistic")?.[1];
    const f = fOf('=OLS(A1:A4,B1:B4,FALSE,FALSE,"HC0")');
    assert.equal(typeof f, "number");
    assert.equal(f, fOf('=WLS(A1:A4,B1:B4,C1:C4,FALSE,FALSE,TRUE,"HC0")'));
  });

  it("keeps exact scores for whole-number columns and y a power of two apart from 1, as the fit's scaling would", () => {
    const n = BUDGET_CLUSTERS * BUDGET_PER_CLUSTER;
    const [last, cluster] = [columnName(BUDGET_COVARIATES + 2), columnName(BUDGET_COVARIATES + 3)];
    const did = spilledBeside(`=DID(A1:A${n},B1:B${n},C1:C${n},D1:${last}${n},${cluster}1:${cluster}${n})`, budgetRows());
    assert.deepEqual(did.find((row) => row[0] === "treated:post")?.slice(2, 4), [0, "#NUM!"]);
    const interacted = budgetRows().map(([y = 0, treated = 0, post = 0, ...rest]) => [y * BUDGET_SCALE, treated, post, treated * post, ...rest]);
    const [lastX, olsCluster] = [columnName(BUDGET_COVARIATES + 3), columnName(BUDGET_COVARIATES + 4)];
    const ols = spilledBeside(`=OLS(A1:A${n},B1:${lastX}${n},TRUE,FALSE,"cluster",${olsCluster}1:${olsCluster}${n})`, interacted);
    assert.deepEqual(ols.find((row) => row[0] === "x3")?.slice(2, 4), [0, "#NUM!"]);
  });

  it("answers what WLS with unit weights answers at the edge of the exact-score budget", () => {
    const rows = boundaryRows();
    const n = rows.length;
    const [lastX, cluster, weight] = [columnName(BUDGET_COVARIATES + 3), columnName(BUDGET_COVARIATES + 4), columnName(BUDGET_COVARIATES + 5)];
    const seOf = (formula: string): unknown =>
      spilledBeside(formula, rows)
        .find((row) => row[0] === "x3")
        ?.slice(2, 4);
    const ols = seOf(`=OLS(A1:A${n},B1:${lastX}${n},TRUE,FALSE,"cluster",${cluster}1:${cluster}${n})`);
    assert.deepEqual(ols, [0, "#NUM!"]);
    assert.deepEqual(seOf(`=WLS(A1:A${n},B1:${lastX}${n},${weight}1:${weight}${n},TRUE,FALSE,TRUE,"cluster",${cluster}1:${cluster}${n})`), ols);
  });

  it(`answers what WLS with unit weights answers on generated rows of far-apart powers (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const rows = Array.from({ length: ROWS }, (_, i) => [entry(random), entry(random), entry(random), 1, i % 2]);
      const covType = pick(random, COV_TYPES);
      const [ols, wls] = bothFits(rows, covType.replace("E1:E4", `E1:E${ROWS}`));
      assert.deepEqual(ols, wls, `seed ${SEED} ${covType} ${JSON.stringify(rows)}`);
    });
  });
});
