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

  it(`answers what WLS with unit weights answers on generated rows of far-apart powers (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const rows = Array.from({ length: ROWS }, (_, i) => [entry(random), entry(random), entry(random), 1, i % 2]);
      const covType = pick(random, COV_TYPES);
      const [ols, wls] = bothFits(rows, covType.replace("E1:E4", `E1:E${ROWS}`));
      assert.deepEqual(ols, wls, `seed ${SEED} ${covType} ${JSON.stringify(rows)}`);
    });
  });
});
