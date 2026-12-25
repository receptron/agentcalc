/**
 * GLM's binomial shares near 1 under the share links (logit, probit, cloglog): each link's upper tail 1 − μ formed
 * from η, and fits whose rounded mean would otherwise fix η only to ε/(1 − μ), or whose merged rows would round a few
 * failures away.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { LINKS } from "../../src/engine/functions/glm-links.ts";
import type { CellValue } from "../../src/engine/types.ts";

const RELATIVE_TOLERANCE = 1e-12;
// A group whose share is 1 − d/(2T) beside a group at ½: logit's slope is −ln(2T/d − 1) exactly; probit's is main's.
// Near a share of 1 the rounded mean fixes η only to ε/(1 − μ), so its upper tail is formed from η.
const UPPER_TAIL_CASES = [
  { link: "logit", trials: 1e6, short: 1, slope: -Math.log(1999999), error: 1.048809086469255 },
  { link: "probit", trials: 5e8, short: 3, slope: -5.816757737952537, error: 0.22043585788602615 },
];
const UPPER_TAIL_SCALES = [1, 3, -2, 1e-12, 1e12];
const UPPER_TAIL_TOLERANCE = 1e-9;
// 2^53 successes beside a lone failure at one x: merged, the share 1 − 1/(2^53 + 1) would round to 1.
const LONE_FAILURE_TRIALS = 2 ** 53;
const LONE_FAILURE_SCALES = [1, 3];
// Three failures beside 2^53 successes: the total 2^53 + 3 is no double, so merged it would read as four.
const FEW_FAILURES = 3;
// Five rows of 2^53 trials with one failure each: main's SE, which merging must keep.
const COPIES = 5;
const COPIES_ERROR = 0.053700171679329986;
// Calendar years beside 2e8 trials whose scores cancel at 2020, and a lone failure at 2022: main fits it.
const YEAR_ROWS = [
  [5e7, 2020, 2e8],
  [1.5e8, 2020, 2e8],
  [100000001, 2021, 4e8],
  [0, 2022, 1],
];
const YEAR_SLOPE = -0.25;
const YEAR_TOLERANCE = 1e-8;
// Two rows of 2^102 trials at x = 2^-51, all failures and all successes, beside a group at ½ at x = 1.
const HUGE_TRIALS = 2 ** 102;
const HUGE_TRIALS_X = 2 ** -51;
const HUGE_TRIALS_SLOPE_ERROR = 0.2500000000000001;
const FEW_FAILURE_ERRORS = { probit: 0.07043561141432184, cloglog: 0.01620032602772027 } as const;
// η past which each share link's μ rounds to 1, where only η still holds 1 − μ.
const TAIL_ETAS = { logit: 38, probit: 9, cloglog: 4 } as const;

const isNear = (value: CellValue | undefined, reference: number): boolean =>
  typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

const slopeRow = (formula: string, rows: number[][]): CellValue[] => spilledBeside(formula, rows).find((row) => row[0] === "x1") ?? [];

describe("GLM's shares near 1 under logit and probit", () => {
  it("forms each share link's upper tail 1 − μ from η, matching 1 − μ where that is exact and resolving it past 1", () => {
    (["logit", "probit", "cloglog"] as const).forEach((name) => {
      const { mean, upperTail } = LINKS[name];
      assert.ok(upperTail !== undefined, name);
      [-3, -0.5, 0, 0.5, 1].forEach((eta) => assert.ok(Math.abs(upperTail(eta) - (1 - mean(eta))) <= 1e-15, `${name} at ${eta}`));
      const far = TAIL_ETAS[name];
      assert.ok(upperTail(far) > 0 && mean(far) === 1, `${name} past 1: ${upperTail(far)}`);
    });
    assert.ok(Math.abs((LINKS.logit.upperTail?.(TAIL_ETAS.logit) ?? 0) / Math.exp(-TAIL_ETAS.logit) - 1) <= 1e-12);
    (["identity", "log", "inverse"] as const).forEach((name) => assert.equal(LINKS[name].upperTail, undefined, name));
  });

  it("fits a group just short of all successes, and its complement, in every unit of x, as main", () => {
    UPPER_TAIL_CASES.forEach(({ link, trials, short, slope, error }) =>
      UPPER_TAIL_SCALES.forEach((scale) =>
        [1, -1].forEach((orientation) => {
          const rows = [
            [trials, 0, trials],
            [trials - short, 0, trials],
            [4, scale, 20],
            [16, scale, 20],
          ].map(([successes = 0, x = 0, total = 0]) => [orientation === 1 ? successes : total - successes, x, total]);
          const [coefficient, standardError] = slopeRow(`=GLM(A1:A4,B1:B4,"binomial","${link}",,,,C1:C4)`, rows).slice(1, 3);
          const fits =
            Math.abs((Number(coefficient) * scale) / (orientation * slope) - 1) <= UPPER_TAIL_TOLERANCE &&
            Math.abs((Number(standardError) * Math.abs(scale)) / error - 1) <= UPPER_TAIL_TOLERANCE;
          assert.ok(fits, `${link} ${orientation} at ${scale}: ${coefficient}, ${standardError}`);
        }),
      ),
    );
  });
});

describe("GLM's few failures among 2^53 successes at one x", () => {
  it("keeps one failure per row of five identical rows of 2^53 trials, with χ² 0 and main's SE", () => {
    const rows = Array.from({ length: COPIES }, () => [LONE_FAILURE_TRIALS - 1, 1, LONE_FAILURE_TRIALS]);
    const table = spilledBeside(`=GLM(A1:A5,B1:B5,"binomial","probit",FALSE,,,C1:C5)`, rows);
    const [coefficient, error] = (table.find((row) => row[0] === "x1") ?? []).slice(1, 3);
    const failures = (LINKS.probit.upperTail?.(Number(coefficient)) ?? 0) * COPIES * LONE_FAILURE_TRIALS;
    const pearson = table.find((row) => String(row[0]).startsWith("Pearson"))?.[1];
    const fits = Math.abs(failures / COPIES - 1) <= UPPER_TAIL_TOLERANCE && isNear(error, COPIES_ERROR);
    assert.ok(fits && pearson === 0, `${coefficient}, ${error}, ${pearson}`);
  });

  it("recovers three failures among 2^53 successes with the rows' own SE and Pearson χ²", () => {
    (["probit", "cloglog"] as const).forEach((link) => {
      const rows = [
        [LONE_FAILURE_TRIALS, 1, LONE_FAILURE_TRIALS],
        [0, 1, FEW_FAILURES],
      ];
      const table = spilledBeside(`=GLM(A1:A2,B1:B2,"binomial","${link}",FALSE,,,C1:C2)`, rows);
      const [coefficient, error] = (table.find((row) => row[0] === "x1") ?? []).slice(1, 3);
      const failures = (LINKS[link].upperTail?.(Number(coefficient)) ?? 0) * (LONE_FAILURE_TRIALS + FEW_FAILURES);
      const pearson = table.find((row) => String(row[0]).startsWith("Pearson"))?.[1];
      const fits = Math.abs(failures / FEW_FAILURES - 1) <= UPPER_TAIL_TOLERANCE && isNear(error, FEW_FAILURE_ERRORS[link]);
      assert.ok(fits && pearson === LONE_FAILURE_TRIALS, `${link}: ${coefficient}, ${error}, ${pearson}`);
    });
  });

  it("recovers a lone failure among 2^53 successes at one x under every share link", () => {
    (["logit", "probit", "cloglog"] as const).forEach((link) =>
      LONE_FAILURE_SCALES.forEach((scale) => {
        const rows = [
          [LONE_FAILURE_TRIALS, scale, LONE_FAILURE_TRIALS],
          [0, scale, 1],
        ];
        const [coefficient, error] = slopeRow(`=GLM(A1:A2,B1:B2,"binomial","${link}",FALSE,,,C1:C2)`, rows).slice(1, 3);
        const failureShare = (LINKS[link].upperTail?.(Number(coefficient) * scale) ?? 0) * (LONE_FAILURE_TRIALS + 1);
        assert.ok(
          Math.abs(failureShare - 1) <= UPPER_TAIL_TOLERANCE && typeof error === "number" && error > 0,
          `${link} at ${scale}: ${coefficient}, ${error}`,
        );
      }),
    );
  });
});

describe("GLM's binomial identity fits whose rows' scores cancel at one x", () => {
  it("confirms an interior fit over calendar years and 2e8 trials, as main does", () => {
    const table = spilledBeside(`=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)`, YEAR_ROWS);
    const slope = table.find((row) => row[0] === "x1") ?? [];
    assert.ok(Math.abs(Number(slope[1]) / YEAR_SLOPE - 1) <= YEAR_TOLERANCE && typeof slope[2] === "number", JSON.stringify(table));
  });

  it("confirms the fit at ½ whose rows carry 2^102 trials near the constant's direction, as main", () => {
    const rows = [
      [0, HUGE_TRIALS_X, HUGE_TRIALS],
      [HUGE_TRIALS, HUGE_TRIALS_X, HUGE_TRIALS],
      [1, 1, 2],
      [1, 1, 2],
    ];
    const table = spilledBeside(`=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)`, rows);
    const [constant = [], slope = []] = ["const", "x1"].map((name) => table.find((row) => row[0] === name));
    assert.ok(constant[1] === 0.5 && slope[1] === 0 && isNear(slope[2], HUGE_TRIALS_SLOPE_ERROR), JSON.stringify(table));
  });
});

// Every row a few successes short of its 1e8 trials: each share keeps its tail 1 − s/T only to ε/(1 − s/T), which
// bounds how closely the fit can mirror its complement's.
const SHORT_TRIALS = 1e8;
const SHORT_BY = [1, 2, 4];
const MIRROR_TOLERANCE = 1e-7;

/** The constant's and the slope's coefficient and error for successes `successes` of SHORT_TRIALS at x = 0, 1, 2,
 *  failing unless all four are finite numbers. */
function shortFit(link: string, successes: readonly number[]): number[] {
  const rows = successes.map((count, x) => [count, x, SHORT_TRIALS]);
  const table = spilledBeside(`=GLM(A1:A3,B1:B3,"binomial","${link}",,,,C1:C3)`, rows);
  const cells = ["const", "x1"].flatMap((name) => (table.find((row) => row[0] === name) ?? [name]).slice(1, 3));
  assert.ok(cells.length === 4 && cells.every((cell) => typeof cell === "number" && Number.isFinite(cell)), `${link}: ${JSON.stringify(table)}`);
  return cells.map(Number);
}

describe("GLM's rows each a few successes short of all their trials", () => {
  it("fits them under logit and probit as the complement's fit mirrored, and fits them under cloglog", () => {
    (["logit", "probit"] as const).forEach((link) => {
      const [near, complement] = [
        shortFit(
          link,
          SHORT_BY.map((short) => SHORT_TRIALS - short),
        ),
        shortFit(link, SHORT_BY),
      ];
      const mirrored = complement.map((value, at) => (at % 2 === 0 ? -value : value));
      near.forEach((value, at) =>
        assert.ok(Math.abs(value - (mirrored[at] ?? Number.NaN)) <= MIRROR_TOLERANCE * Math.abs(mirrored[at] ?? 0), `${link} ${at}: ${value}`),
      );
    });
    shortFit(
      "cloglog",
      SHORT_BY.map((short) => SHORT_TRIALS - short),
    );
  });
});
