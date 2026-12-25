// GLM's IRLS over repeated design rows merged (glm-rows-math.ts), and over weights far from 1: a group of one x whose
// signed outcomes cancel, many copies of a few rows, and weights whose sums pass the doubles while the answer fits.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { countsSeparate, mergedRows } from "../../src/engine/functions/glm-rows-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

// Outcomes and weights no merge may round: a single row keeps its own outcome, not y·w/w.
const LONE_OUTCOMES = [0.1, 0.7, 0.3];
const LONE_WEIGHTS = [3, 7, 0.1];
const ONE_COLUMN = [[1, 2, 3]];
// Two rows of one x whose outcomes cancel exactly only when summed before a mean is taken from them.
const CANCELLING_OUTCOMES = [1e300, 1, -1e300];
const BINOMIAL_SHARES = [0.5, 0.25];
const BINOMIAL_TRIALS = [2, 4];
// #649's rows (successes, x, trials): two of 2^220 trials at a tiny x whose scores cancel, and two of 2 at 1.5.
const HUGE_TRIALS = 2 ** 220;
const TINY_X = 1.2 * 2 ** -110;
const CANCELLING_SCORE_ROWS = [
  [0, TINY_X, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, HUGE_TRIALS],
  [1, 1.5, 2],
  [1, 1.5, 2],
];
const CANCELLING_SCORE_SCALES = [1, 13, 3, 1e-6, 25, 50, 85, 100];
// Codex's fifth row, one balanced pair more at the tiny x: the group's trials total 2^221 + 2, which no double holds.
const UNMERGEABLE_ROW = [1, TINY_X, 2];
const CANCELLING_SCORE_TOLERANCE = 1e-12;
// Codex's five rows beside 2^110 trials: a maximum with a group on the edge, and a fit main polishes to an intercept.
const EDGE_TRIALS = 2 ** 110;
const EDGE_GROUP_ROWS = [
  [0, 0, 1],
  [EDGE_TRIALS, 1, EDGE_TRIALS],
  [0, 1, 3 * EDGE_TRIALS],
  [3 * EDGE_TRIALS, 3, 3 * EDGE_TRIALS],
  [0, 3, EDGE_TRIALS],
];
const POLISHED_SHIFT = 12 * 2 ** 58;
const POLISHED_ROWS = [
  [0, 0, 1],
  [EDGE_TRIALS + POLISHED_SHIFT, 1, EDGE_TRIALS + POLISHED_SHIFT],
  [0, 1, 6 * EDGE_TRIALS - POLISHED_SHIFT],
  [2 * EDGE_TRIALS, 2, 2 * EDGE_TRIALS],
  [0, 2, 5 * EDGE_TRIALS],
];
// Codex's rows (successes, x1, x2, trials) whose x2 contrast of 2^-56 a merged group's rounded successes would erase,
// and with a fifth row whose settled predictor rounds to a spurious x2 though every share is ½.
const HALF_ULP_SHARE = 2 ** -55;
const ROUNDED_GROUP_ROWS = [
  [0, TINY_X, 0, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, 0, HUGE_TRIALS],
  [HALF_ULP_SHARE * HUGE_TRIALS, TINY_X, 1, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, 1, HUGE_TRIALS],
  [1, 1.5, 0, 2],
  [1, 1.5, 0, 2],
];
const MISSED_SHARE_ROWS = [
  ...ROUNDED_GROUP_ROWS.slice(0, 4),
  [(1 / 16 - HALF_ULP_SHARE) * HUGE_TRIALS, TINY_X, 1, HUGE_TRIALS / 8],
  ...ROUNDED_GROUP_ROWS.slice(4),
];
// Codex's rows whose x2 = 1 successes sum to (3 − 2^-53)·2^220 though their divided shares sum to 1 exactly.
const ROUNDED_SHARE_ROWS = [
  [0, TINY_X, 0, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, 0, HUGE_TRIALS],
  [0.7500000000000003 * HUGE_TRIALS, TINY_X, 1, 3 * HUGE_TRIALS],
  [2.2499999999999996 * HUGE_TRIALS, TINY_X, 1, 3 * HUGE_TRIALS],
  [1, 1.5, 0, 2],
  [1, 1.5, 0, 2],
];
// Codex's rows whose first group's predictor passes ½ by the smallest number over 8s, a score scaling or rounding hides.
const HIDDEN_SCORE_SCALES = [1, 4];
const hiddenScoreRows = (scale: number): number[][] => [
  [0, TINY_X, Number.MIN_VALUE, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, Number.MIN_VALUE, HUGE_TRIALS],
  [1, 1.5, 0, 2],
  [1, 1.5, 0, 2],
  [5, TINY_X, scale, 8],
  [3, TINY_X, -scale, 8],
];
// Codex's rows with −m and m successes beside the tiny x: −m's share divides to −0, and the counts cancel in a total.
const NEGATIVE_COUNT_ROWS = (tiny: number): number[][] => [
  [-tiny, TINY_X, HUGE_TRIALS],
  [HUGE_TRIALS, TINY_X, HUGE_TRIALS],
  [tiny, TINY_X, 1],
  [1, TINY_X, 1],
  [1, 1.5, 2],
  [1, 1.5, 2],
];
const twoColumnFormula = (rows: number): string => `=GLM(A1:A${rows},B1:C${rows},"binomial","identity",,,,D1:D${rows})`;
// Main's polished intercept for POLISHED_ROWS, which the saturation fallback must not cut short.
const POLISHED_INTERCEPT = 7.237488871900438e-16;
// #535's round-8 group: y = −1 and 1 at x = s, whose mean 0 a log or inverse link reaches only at an infinite predictor.
const SCALES = [1, 3, 1e-6, 1e6];
const ZERO_MEAN_GROUP = [-1, 1];
const POSITIVE_GROUP = [-1, 1.5];
const BASE_OUTCOME = 4;
// The positive group's mean 0.25 against the base's 4: log slope·s = ln(1/16), inverse slope·s = 4 − 1/4.
const LOG_SLOPE = Math.log(1 / 16);
const INVERSE_SLOPE = 3.75;
const RELATIVE_TOLERANCE = 1e-12;
// The existing Gaussian OLS rows, copied many times over.
const OLS_ROWS = [
  [1, 0],
  [0, 3],
  [5, 6],
  [6, 9],
  [8, 12],
];
const COPIES = 1000;
// Outcomes whose weights pass the doubles in one unit of x and not another: Gaussian inverse at u·[1, 2, 3] and
// Poisson identity at v·[1, 2, 3], one column of s, no constant.
const HUGE_OUTCOME = 3e76;
const TINY_OUTCOME = 5e-308;
const WEIGHT_SCALES = [1, 2, 3, 4, 1e-100, 1e100];
const SQRT_THREE = Math.sqrt(3);
// Copies of those rows: merged, each row's count multiplies a weight already near the doubles' end.
const REPEATED_OUTCOME = 1e-307;
const POISSON_COPIES = 7;
const INVERSE_COPIES = 4;
// #535's round-9 rows: a second column C symmetric in each group of B, so every row is distinct and C's slope is 0.
const SYMMETRIC_X = [-1, 0, 1];
const CANCELLING_TRIPLE = [0.5, -1, 0.5];
const POSITIVE_TRIPLE = [1.5, 1, 1.5];
// The positive triple's mean 4/3 against the base's 4: log slope·s = ln(1/3), inverse slope·s = 3/4 − 1/4.
const TRIPLE_LOG_SLOPE = Math.log(1 / 3);
const TRIPLE_INVERSE_SLOPE = 0.5;
// Triples whose sum cancels to 2^−k: the outcomes fix their mean 2^−k/3 only to the cancellation's share
// ε·Σ|y|/|Σy|, a half at k = 50 and about 5e−7 at k = 30, so where GLM answers, its mean is within that share.
const UNRESOLVED_SHARE = 2 ** -50;
const RESOLVED_SHARE = 2 ** -30;
const cancellationShare = (outcomes: readonly number[]): number =>
  (Number.EPSILON * outcomes.reduce((total, y) => total + Math.abs(y), 0)) / Math.abs(outcomes.reduce((total, y) => total + y, 0));
// The group's fitted mean from its slope·s against the base group's mean 4: e^(b·s)·4 for log, 1/(1/4 + b·s) inverse.
const fittedMean = (link: string, slopeTimesScale: number): number =>
  link === "log" ? BASE_OUTCOME * Math.exp(slopeTimesScale) : 1 / (1 / BASE_OUTCOME + slopeTimesScale);
const meanWithin = (link: string, slopeTimesScale: number, outcomes: readonly number[]): boolean => {
  const exact = outcomes.reduce((total, y) => total + y, 0) / outcomes.length;
  return Math.abs(fittedMean(link, slopeTimesScale) - exact) <= cancellationShare(outcomes) * exact;
};
const cancellingTriple = (share: number): number[] => [0.5, -1 + share, 0.5];
// Fits a single row's tiny mean does not decide, the other rows identifying the slope (no constant):
// Poisson log's root of 190 − 2e^b + 10e^(−10b), Gaussian log's ln 0.2, and binomial logit's slope with its SE.
const POISSON_ROOT = 4.553876891600541;
const GAUSSIAN_LOG = Math.log(0.2);
const LOGIT_SLOPE = -1.370741948112406;
const LOGIT_ERROR = 0.017595724054775462;
// Gaussian inverse SE at a column of 1 and of 1/2: the dispersion near 1e−158 against an inverse information past
// the doubles.
const DISPERSED_OUTCOME = 9e-78;
const DISPERSED_ROWS = [0.99, 1, 1.01];
// Round 12: a Poisson contrast resting on two tiny-mean rows (main fits it), a Gaussian group whose zero outcome
// would supply the rank the cancelling rows lack, and Gaussian identity errors past the doubles before their root.
const COSH_SLOPE = 4.499809670330265;
const ZERO_RANK_TAIL = [0.5, -0.5 + 2 ** -50, 0, -0.5 + 2 ** -50, 0.5];
// The same tail with its middle outcome a negligible 2^−100 rather than 0.
const NEGLIGIBLE_TAIL = ZERO_RANK_TAIL.map((y, row) => (row === 2 ? 2 ** -100 : y));
// Two signed rows at ±k·s beside the zero pair at ±s, for k = 1 and 1e−15: both prefer a contrast of 0.
const PAIRED_SHARES = [1, 1e-15];
const PAIRED_ERRORS = [2.5000012499996878, 0.5000002499999375];
const FIVE_X = [-2, -1, 0, 1, 2];
const ROOTED_CASES: [number[], number][] = [
  [[0, 2 ** -536], 3 * 2 ** -199],
  [[-7e153, 9e153], 0.5],
];
// A signed escaping row inside the span of the resolving rows, beside a contrast only outcomes of 0 pin at 0.
const SPANNED_SLOPE = Math.log(0.2);
// The signed pair alone, without the zero pair: main's slope SE and contrast SE·s (the pair barely pins the contrast).
const SIGNED_PAIR_ERRORS = [0.0035355339059327364, 6.280369834734996e31];
// Poisson identity counts near the largest double, whose weighted moments pass it unless a power of two is taken out.
const NEAR_MAX_COUNTS = [2e307, 4e307, 6e307];
const NEAR_MAX_SCALES = [1, 2, 3, 4, 1e6];
// Five equal counts whose merged weight times mean passes the largest double; two rows of trials whose sum does.
const REPEATED_NEAR_MAX_COUNT = 3e307;
const REPEATED_NEAR_MAX_ROWS = 5;
const NEAR_MAX_TRIALS = [1e308, 1e308];
// Each trials row's mean share 1/2 gives information 1e308/4 per row: SE √(2/1e308)/s.
const NEAR_MAX_TRIALS_ERROR = Math.sqrt(2 / 1e308);
// Blocks of far different sizes in one fit: a Gaussian pair at ±1e150 beside a pair at 1e-190 whose own column is 1,
// and binomial trials of 1e308 beside a block of 2 trials whose SEs are √82 and 8.
const MIXED_GAUSSIAN_ROWS = [
  [1e150, 1, 0],
  [-1e150, -1, 0],
  [1e-190, 0, 1e-190],
  [1e-190, 0, 1e-190],
];
const MIXED_TRIALS_ROWS = [
  [5e307, 1, 0, 0, 1e308],
  [5e307, 1, 0, 0, 1e308],
  [1, 0, 1, 1, 2],
  [1, 0, 1, 1.25, 2],
];
const MIXED_TRIALS_ERRORS = [Math.sqrt(2 / 1e308), Math.sqrt(82), 8];
// Further from the large block: a 1e-260 pair below any common shift's reach, fractional trials of 2e-90 (SEs ×1e45),
// and a binomial identity fit at means of 1/2 (main's coefficients ½, ½, 0, x3's SE 64).
const FAR_GAUSSIAN_ROWS = MIXED_GAUSSIAN_ROWS.map((row, index) => (index < 2 ? row : [1e-260, 0, 1e-260]));
const FRACTIONAL_TRIALS_ROWS = MIXED_TRIALS_ROWS.map((row, index) => (index < 2 ? row : [1e-90, row[1] ?? 0, row[2] ?? 0, row[3] ?? 0, 2e-90]));
const FRACTIONAL_TRIALS_ERRORS = [Math.sqrt(2 / 1e308), Math.sqrt(82) * 1e45, 8e45];
const IDENTITY_TRIALS_ROWS = [
  [5e305, 1, 0, 0, 1e306],
  [5e305, 1, 0, 0, 1e306],
  [1, 0, 1, 1, 2],
  [1, 0, 1, 1.0078125, 2],
];
const IDENTITY_TRIALS_X3_ERROR = 64;
const MIXED_TOLERANCE = 1e-12;
// Two repeated rows of 3e307 trials at a share of ½: merged, 6e307 trials times the base 4 would pass the doubles.
const REPEATED_TRIALS = 3e307;
const REPEATED_TRIALS_SCALES = [0.25, 1, 3, 1e6];
// A lone failure, or three, beside 2^53 successes at one x: merged, the share would round onto 1 or read as four.
const LONE_FAILURE_TRIALS = 2 ** 53;
const FEW_FAILURES = 3;
// Many rows of two outcomes at one x, past the runtime's argument limit for a spread call.
const MANY_ROWS = 200000;
const SPANNED_ERRORS = [2.886752067635875, 0.577350413527175];

const isNear = (value: CellValue | undefined, reference: number): boolean =>
  typeof value === "number" && Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

const slopeRow = (formula: string, rows: number[][]): CellValue[] => spilledBeside(formula, rows).find((row) => row[0] === "x1") ?? [];

describe("GLM's repeated design rows merged", () => {
  it("leaves rows that do not repeat exactly as they are", () => {
    assert.deepEqual(mergedRows(LONE_OUTCOMES, LONE_WEIGHTS, ONE_COLUMN), { ys: LONE_OUTCOMES, weights: LONE_WEIGHTS, design: ONE_COLUMN, counts: [1, 1, 1] });
  });

  it("merges each repeated row into its first, summing its weights and outcomes exactly", () => {
    assert.deepEqual(mergedRows(CANCELLING_OUTCOMES, [1, 1, 1], [[2, 5, 2]]), { ys: [0, 1], weights: [2, 1], design: [[2, 5]], counts: [2, 1] });
    assert.deepEqual(mergedRows(BINOMIAL_SHARES, BINOMIAL_TRIALS, [[1, 1]]), { ys: [1 / 3], weights: [6], design: [[1]], counts: [2] });
  });

  it("keeps apart repeated rows whose mean outcome rounds onto their least or greatest", () => {
    const rows = mergedRows([1, 0], [LONE_FAILURE_TRIALS, 1], [[1, 1]]);
    assert.deepEqual(rows.counts, [1, 1]);
    assert.deepEqual(mergedRows([1, 0.5], [3, 1], [[1, 1]]), { ys: [0.875], weights: [4], design: [[1]], counts: [2] });
  });

  it("keeps apart repeated rows whose summed weight is no double or whose mean misses an outcome's distance", () => {
    assert.deepEqual(mergedRows([1, 0], [LONE_FAILURE_TRIALS, FEW_FAILURES], [[1, 1]]).counts, [1, 1]);
    assert.deepEqual(mergedRows([1, 0], [2 ** 30, 0.75], [[1, 1]]).counts, [1, 1]);
    assert.deepEqual(mergedRows([1, 0], [2 ** 52, FEW_FAILURES], [[1, 1]]).counts, [2]);
    const many = Array.from({ length: MANY_ROWS }, (_, row) => 1 + (row % 2));
    const merged = mergedRows(
      many,
      many.map(() => 1),
      [many.map(() => 1)],
    );
    assert.deepEqual([merged.counts, merged.ys], [[MANY_ROWS], [1.5]]);
  });

  it("merges rows of one outcome to that outcome, not to a rounded division of their sums", () => {
    const share = 1 - 2 ** -53;
    const copies = [share, share, share, share, share];
    assert.deepEqual(
      mergedRows(
        copies,
        copies.map(() => LONE_FAILURE_TRIALS),
        [copies.map(() => 1)],
      ).ys,
      [share],
    );
  });

  it("keeps apart repeated rows whose summed weight or mean outcome passes the doubles", () => {
    const halves = [0.5, 0.5];
    assert.deepEqual(mergedRows(halves, NEAR_MAX_TRIALS, [[1, 1]]), { ys: halves, weights: NEAR_MAX_TRIALS, design: [[1, 1]], counts: [1, 1] });
    assert.deepEqual(mergedRows([Number.MAX_VALUE, Number.MAX_VALUE / 2], [2, 2], [[1, 1]]).counts, [1, 1]);
  });

  it("compares whole design rows and merges nothing from no rows", () => {
    assert.deepEqual(
      mergedRows(
        [1, 2],
        [1, 1],
        [
          [1, 1],
          [0, 1],
        ],
      ).counts,
      [1, 1],
    );
    assert.deepEqual(mergedRows([], [], [[]]), { ys: [], weights: [], design: [[]], counts: [] });
  });
});

const groupRows = (group: readonly number[], scale: number): number[][] => [[BASE_OUTCOME, 0], [BASE_OUTCOME, 0], ...group.map((y) => [y, scale])];

describe("GLM's Gaussian log and inverse fits over a group that cancels", () => {
  it("is #NUM! for a group whose mean 0 only an infinite predictor reaches, in any units", () => {
    ["log", "inverse"].forEach((link) =>
      SCALES.forEach((scale) =>
        assert.equal(spilledBeside(`=GLM(A1:A4,B1:B4,"gaussian","${link}")`, groupRows(ZERO_MEAN_GROUP, scale))[0]?.[0], "#NUM!", `${link} at ${scale}`),
      ),
    );
  });

  it("still fits a group whose mean is positive", () => {
    SCALES.forEach((scale) => {
      const rows = groupRows(POSITIVE_GROUP, scale);
      const [log, inverse] = ["log", "inverse"].map((link) => slopeRow(`=GLM(A1:A4,B1:B4,"gaussian","${link}")`, rows)[1]);
      assert.ok(isNear(Number(log) * scale, LOG_SLOPE) && isNear(Number(inverse) * scale, INVERSE_SLOPE), `${scale}: ${log}, ${inverse}`);
    });
  });

  it("fits many copies of a few rows as it fits the rows once", () => {
    const formula = (rows: number): string => `=GLM(A1:A${rows},B1:B${rows},"gaussian","identity")`;
    const once = slopeRow(formula(OLS_ROWS.length), OLS_ROWS)[1];
    const copied = slopeRow(formula(OLS_ROWS.length * COPIES), Array.from({ length: COPIES }, () => OLS_ROWS).flat())[1];
    assert.ok(typeof once === "number" && isNear(copied, once), `${copied} against ${once}`);
  });
});

describe("GLM's fits whose weights pass the doubles", () => {
  it("answers Gaussian inverse's closed form 1/(2us) and SE 1/(4√3·us) in any units", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const [, coefficient, error] = slopeRow(
        `=GLM(A1:A3,B1:B3,"gaussian","inverse",FALSE)`,
        [1, 2, 3].map((k) => [HUGE_OUTCOME * k, scale]),
      );
      const expected = 1 / (2 * HUGE_OUTCOME * scale);
      assert.ok(isNear(coefficient, expected) && isNear(error, expected / (2 * SQRT_THREE)), `${scale}: ${coefficient}, ${error}`);
    });
  });

  it("answers Poisson identity's closed form 2v/s and SE √(2v/3)/s in any units", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const [, coefficient, error] = slopeRow(
        `=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)`,
        [1, 2, 3].map((k) => [TINY_OUTCOME * k, scale]),
      );
      const ok = isNear(coefficient, (2 * TINY_OUTCOME) / scale) && isNear(error, Math.sqrt((2 * TINY_OUTCOME) / 3) / scale);
      assert.ok(ok, `${scale}: ${coefficient}, ${error}`);
    });
  });
});

const tripleRows = (group: readonly number[], scale: number): number[][] => [
  ...SYMMETRIC_X.map((x) => [BASE_OUTCOME, 0, x]),
  ...group.map((y, row) => [y, scale, SYMMETRIC_X[row] ?? 0]),
];
const copied = (rows: number[][], copies: number): number[][] => Array.from({ length: copies }, () => rows).flat();

describe("GLM's Gaussian log and inverse fits over distinct rows", () => {
  it("is #NUM! for a group whose mean 0 only an infinite predictor reaches, though no rows repeat", () => {
    ["log", "inverse"].forEach((link) =>
      SCALES.forEach((scale) =>
        assert.equal(spilledBeside(`=GLM(A1:A6,B1:C6,"gaussian","${link}")`, tripleRows(CANCELLING_TRIPLE, scale))[0]?.[0], "#NUM!", `${link} at ${scale}`),
      ),
    );
  });

  it("still fits the same rows with a positive mean", () => {
    SCALES.forEach((scale) => {
      const rows = tripleRows(POSITIVE_TRIPLE, scale);
      const [log, inverse] = ["log", "inverse"].map((link) => slopeRow(`=GLM(A1:A6,B1:C6,"gaussian","${link}")`, rows)[1]);
      assert.ok(isNear(Number(log) * scale, TRIPLE_LOG_SLOPE) && isNear(Number(inverse) * scale, TRIPLE_INVERSE_SLOPE), `${scale}: ${log}, ${inverse}`);
    });
  });
});

describe("GLM's copied rows whose weights pass the doubles", () => {
  it("answers Poisson identity's closed form over copies, its SE shrinking by the copies' root", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const rows = copied(
        [1, 2, 3].map((k) => [REPEATED_OUTCOME * k, scale]),
        POISSON_COPIES,
      );
      const [, coefficient, error] = slopeRow(`=GLM(A1:A${rows.length},B1:B${rows.length},"poisson","identity",FALSE)`, rows);
      const ok = isNear(coefficient, (2 * REPEATED_OUTCOME) / scale) && isNear(error, Math.sqrt((2 * REPEATED_OUTCOME) / rows.length) / scale);
      assert.ok(ok, `${scale}: ${coefficient}, ${error}`);
    });
  });

  it("answers Gaussian inverse's closed form over copies, its SE by the copies' residual degrees of freedom", () => {
    WEIGHT_SCALES.forEach((scale) => {
      const rows = copied(
        [1, 2, 3].map((k) => [HUGE_OUTCOME * k, scale]),
        INVERSE_COPIES,
      );
      const [, coefficient, error] = slopeRow(`=GLM(A1:A${rows.length},B1:B${rows.length},"gaussian","inverse",FALSE)`, rows);
      const expected = 1 / (2 * HUGE_OUTCOME * scale);
      // Once, SSE over 2 degrees of freedom; copied, k·SSE over 3k − 1 against k times the information.
      const errorShare = Math.sqrt(2 / (rows.length - 1));
      assert.ok(isNear(coefficient, expected) && isNear(error, (expected / (2 * SQRT_THREE)) * errorShare), `${scale}: ${coefficient}, ${error}`);
    });
  });
});

describe("GLM's Gaussian log and inverse fits over a nearly cancelling group", () => {
  it("answers, where it answers, a mean within the outcomes' cancellation share, in every unit of x", () => {
    [UNRESOLVED_SHARE, RESOLVED_SHARE].forEach((share) =>
      ["log", "inverse"].forEach((link) =>
        SCALES.forEach((scale) => {
          const table = spilledBeside(`=GLM(A1:A6,B1:C6,"gaussian","${link}")`, tripleRows(cancellingTriple(share), scale));
          const slope = table.find((row) => row[0] === "x1")?.[1];
          const answers = typeof slope === "number" && meanWithin(link, slope * scale, cancellingTriple(share));
          assert.ok(answers || (share === UNRESOLVED_SHARE && table[0]?.[0] === "#NUM!"), `${share}, ${link} at ${scale}: ${slope}`);
        }),
      ),
    );
  });
});

describe("GLM's fits with a tiny mean the other rows do not need", () => {
  it("fits Poisson log, Gaussian log and binomial logit where the remaining rows identify the slope", () => {
    SCALES.forEach((scale) => {
      const poisson = slopeRow(`=GLM(A1:A3,B1:B3,"poisson","log",FALSE)`, [
        [100, scale],
        [100, scale],
        [1, -10 * scale],
      ]);
      const gaussian = slopeRow(`=GLM(A1:A3,B1:B3,"gaussian","log",FALSE)`, [
        [0.2, scale],
        [0.2, scale],
        [0.001, 50 * scale],
      ]);
      const logit = slopeRow(`=GLM(A1:A3,B1:B3,"binomial","logit",FALSE,FALSE,TRUE,C1:C3)`, [
        [2000, scale, 10000],
        [2000, scale, 10000],
        [1, 50 * scale, 1],
      ]);
      assert.ok(
        isNear(Number(poisson[1]) * scale, POISSON_ROOT) && isNear(Number(gaussian[1]) * scale, GAUSSIAN_LOG),
        `${scale}: ${poisson[1]}, ${gaussian[1]}`,
      );
      assert.ok(isNear(Number(logit[1]) * scale, LOGIT_SLOPE) && isNear(Number(logit[2]) * scale, LOGIT_ERROR), `${scale}: ${JSON.stringify(logit)}`);
    });
  });
});

describe("GLM's covariance where the dispersion brings it back into range", () => {
  it("answers twice the Gaussian inverse SE at half the column, with z and p unchanged", () => {
    const fitAt = (column: number): CellValue[] =>
      slopeRow(
        `=GLM(A1:A3,B1:B3,"gaussian","inverse",FALSE)`,
        DISPERSED_ROWS.map((share) => [DISPERSED_OUTCOME * share, column]),
      );
    const [whole, half] = [fitAt(1), fitAt(0.5)];
    assert.ok(
      isNear(half[2], 2 * Number(whole[2])) && isNear(half[3], Number(whole[3])) && half[4] === whole[4],
      `${JSON.stringify(whole)} / ${JSON.stringify(half)}`,
    );
  });
});

describe("GLM's fits beside signed and zero outcomes, as main", () => {
  it("fits a Poisson contrast that rests only on tiny means, as main does", () => {
    SCALES.forEach((scale) => {
      const rows = [
        [100, 1, 0],
        [100, 1, 0],
        [1, -10, scale],
        [1, -10, -scale],
      ];
      const table = spilledBeside(`=GLM(A1:A4,B1:C4,"poisson","log",FALSE)`, rows);
      const [slope, contrast] = ["x1", "x2"].map((name) => table.find((row) => row[0] === name) ?? []);
      assert.ok(isNear(slope?.[1], COSH_SLOPE) && contrast?.[1] === 0 && typeof contrast[2] === "number", `${scale}: ${JSON.stringify(table)}`);
    });
  });

  it("answers a cancelling Gaussian group's mean, where it answers, within the cancellation's share", () => {
    [ZERO_RANK_TAIL, NEGLIGIBLE_TAIL].forEach((tail) =>
      ["log", "inverse"].forEach((link) =>
        SCALES.forEach((scale) => {
          const rows = [...FIVE_X.map((x) => [BASE_OUTCOME, 0, x]), ...tail.map((y, row) => [y, scale, FIVE_X[row] ?? 0])];
          const table = spilledBeside(`=GLM(A1:A10,B1:C10,"gaussian","${link}")`, rows);
          const slope = table.find((row) => row[0] === "x1")?.[1];
          const answers = typeof slope === "number" && meanWithin(link, slope * scale, tail);
          assert.ok(answers || table[0]?.[0] === "#NUM!", `${link} at ${scale}: ${slope}`);
        }),
      ),
    );
  });
});

describe("GLM's fits where an escaping row stands beside resolving rows, as main", () => {
  it("fits a Gaussian log contrast pinned by outcomes of 0 when the signed escaping row adds no direction", () => {
    SCALES.forEach((scale) => {
      const rows = [
        [0.2, 1, 0],
        [0.2, 1, 0],
        [-0.001, 50, 0],
        [0, 0, scale],
        [0, 0, -scale],
      ];
      const table = spilledBeside(`=GLM(A1:A5,B1:C5,"gaussian","log",FALSE)`, rows);
      const [slope = [], contrast = []] = ["x1", "x2"].map((name) => table.find((row) => row[0] === name));
      const fits = isNear(slope[1], SPANNED_SLOPE) && isNear(slope[2], SPANNED_ERRORS[0] ?? 0) && contrast[1] === 0;
      assert.ok(fits && isNear(Number(contrast[2]) * scale, SPANNED_ERRORS[1] ?? 0), `${scale}: ${JSON.stringify(table)}`);
    });
  });
});

describe("GLM's signed rows whose means the other rows resolve", () => {
  it("fits a Gaussian log contrast both a signed pair and a zero pair hold at 0, as main", () => {
    PAIRED_SHARES.forEach((share) =>
      SCALES.forEach((scale) => {
        const rows = [
          [0.2, 1, 0],
          [0.2, 1, 0],
          [-0.001, 50, share * scale],
          [-0.001, 50, -share * scale],
          [0, 0, scale],
          [0, 0, -scale],
        ];
        const table = spilledBeside(`=GLM(A1:A6,B1:C6,"gaussian","log",FALSE)`, rows);
        const [slope = [], contrast = []] = ["x1", "x2"].map((name) => table.find((row) => row[0] === name));
        const fits = isNear(slope[1], SPANNED_SLOPE) && isNear(slope[2], PAIRED_ERRORS[0] ?? 0) && contrast[1] === 0;
        assert.ok(fits && isNear(Number(contrast[2]) * scale, PAIRED_ERRORS[1] ?? 0), `${share}, ${scale}: ${JSON.stringify(table)}`);
      }),
    );
  });
});

describe("GLM's fits whose sums pass the largest double", () => {
  it("fits a Gaussian log contrast a signed pair alone holds at 0, as main", () => {
    SCALES.forEach((scale) => {
      const rows = [
        [0.2, 1, 0],
        [0.2, 1, 0],
        [-0.001, 50, scale],
        [-0.001, 50, -scale],
      ];
      const table = spilledBeside(`=GLM(A1:A4,B1:C4,"gaussian","log",FALSE)`, rows);
      const [slope = [], contrast = []] = ["x1", "x2"].map((name) => table.find((row) => row[0] === name));
      const fits = isNear(slope[1], SPANNED_SLOPE) && isNear(slope[2], SIGNED_PAIR_ERRORS[0] ?? 0) && contrast[1] === 0;
      assert.ok(fits && Math.abs((Number(contrast[2]) * scale) / (SIGNED_PAIR_ERRORS[1] ?? 0) - 1) <= RELATIVE_TOLERANCE, `${scale}: ${JSON.stringify(table)}`);
    });
  });

  it("fits repeated Poisson identity counts and huge binomial trials near the largest double in every unit of x", () => {
    NEAR_MAX_SCALES.forEach((scale) => {
      const counts = Array.from({ length: REPEATED_NEAR_MAX_ROWS }, () => [REPEATED_NEAR_MAX_COUNT, scale]);
      const [count, countError] = slopeRow(`=GLM(A1:A5,B1:B5,"poisson","identity",FALSE)`, counts).slice(1, 3);
      const mean = REPEATED_NEAR_MAX_COUNT / scale;
      assert.ok(isNear(count, mean) && isNear(countError, Math.sqrt(mean / scale / REPEATED_NEAR_MAX_ROWS)), `${scale}: ${count}, ${countError}`);
      const trials = NEAR_MAX_TRIALS.map((total) => [total / 2, scale, total]);
      const [logit, logitError] = slopeRow(`=GLM(A1:A2,B1:B2,"binomial","logit",FALSE,,,C1:C2)`, trials).slice(1, 3);
      assert.ok(logit === 0 && isNear(logitError, NEAR_MAX_TRIALS_ERROR / scale), `${scale}: ${logit}, ${logitError}`);
    });
  });

  it("keeps a small block's digits and inverse beside a block near the largest double", () => {
    const gaussian = spilledBeside(`=GLM(A1:A4,B1:C4,"gaussian","identity",FALSE)`, MIXED_GAUSSIAN_ROWS);
    const [large = [], small = []] = ["x1", "x2"].map((name) => gaussian.find((row) => row[0] === name));
    assert.ok(isNear(large[1], 1e150) && isNear(small[1], 1), JSON.stringify(gaussian));
    const binomial = spilledBeside(`=GLM(A1:A4,B1:D4,"binomial","logit",FALSE,,,E1:E4)`, MIXED_TRIALS_ROWS);
    const rows = ["x1", "x2", "x3"].map((name) => binomial.find((row) => row[0] === name) ?? []);
    assert.ok(
      rows.every((row, j) => row[1] === 0 && isNear(row[2], MIXED_TRIALS_ERRORS[j] ?? 0)),
      JSON.stringify(binomial),
    );
  });

  it("fits Poisson identity counts near the largest double in every unit of x", () => {
    NEAR_MAX_SCALES.forEach((scale) => {
      const [coefficient, error] = slopeRow(
        `=GLM(A1:A3,B1:B3,"poisson","identity",FALSE)`,
        NEAR_MAX_COUNTS.map((count) => [count, scale]),
      ).slice(1, 3);
      const mean = (NEAR_MAX_COUNTS[1] ?? 0) / scale;
      assert.ok(isNear(coefficient, mean) && isNear(error, Math.sqrt(mean / scale / NEAR_MAX_COUNTS.length)), `${scale}: ${coefficient}, ${error}`);
    });
  });
});

describe("GLM's interior check over repeated rows whose scores cancel", () => {
  it("fits rows of 2^220 trials beside a design spanning 2^110 in any units of x", () => {
    const formula = '=GLM(A1:A4,B1:B4,"binomial","identity",,,,C1:C4)';
    CANCELLING_SCORE_SCALES.forEach((scale) => {
      const rows = CANCELLING_SCORE_ROWS.map(([successes = 0, x = 0, trials = 0]) => [successes, x * scale, trials]);
      const table = spilledBeside(formula, rows);
      const [constant, slope, slopeError] = [table[1]?.[1], table[2]?.[1], table[2]?.[2]];
      assert.deepEqual([constant, slope], [0.5, 0], `at ${scale}: ${JSON.stringify(table[0])}`);
      const scaledError = typeof slopeError === "number" ? slopeError * scale : Number.NaN;
      assert.ok(Math.abs(scaledError - 1 / 6) <= CANCELLING_SCORE_TOLERANCE, `at ${scale}: ${scaledError}`);
    });
  });

  it("keeps #NUM! for a negative count a division rounds to −0, and fits the same rows with both counts 0", () => {
    const formula = '=GLM(A1:A6,B1:B6,"binomial","identity",,,,C1:C6)';
    assert.equal(spilledBeside(formula, NEGATIVE_COUNT_ROWS(Number.MIN_VALUE))[0]?.[0], "#NUM!");
    const control = spilledBeside(formula, NEGATIVE_COUNT_ROWS(0));
    assert.deepEqual([control[1]?.[1], control[2]?.[1]], [0.5, 0], JSON.stringify(control[0]));
  });

  it("fits them with a balanced row more whose group's trials no double holds", () => {
    const table = spilledBeside('=GLM(A1:A5,B1:B5,"binomial","identity",,,,C1:C5)', [...CANCELLING_SCORE_ROWS, UNMERGEABLE_ROW]);
    assert.deepEqual([table[1]?.[1], table[2]?.[1]], [0.5, 0], JSON.stringify(table[0]));
  });

  it("keeps #NUM! where a merged group's outcome is on the edge, and main's polishing where the rows accept", () => {
    const formula = '=GLM(A1:A5,B1:B5,"binomial","identity",,,,C1:C5)';
    assert.equal(spilledBeside(formula, EDGE_GROUP_ROWS)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside(formula, POLISHED_ROWS)[1]?.[1], POLISHED_INTERCEPT);
  });

  it("keeps #NUM! where no fit near the settled one gives every group its share exactly", () => {
    [ROUNDED_GROUP_ROWS, ROUNDED_SHARE_ROWS, ...HIDDEN_SCORE_SCALES.map(hiddenScoreRows)].forEach((rows) =>
      assert.equal(spilledBeside(twoColumnFormula(rows.length), rows)[0]?.[0], "#NUM!"),
    );
  });

  it("answers the saturated fit, x2 and its z exactly 0, where every share is ½ and the settled x2 is not", () => {
    const table = spilledBeside(twoColumnFormula(MISSED_SHARE_ROWS.length), MISSED_SHARE_ROWS);
    assert.deepEqual([table[1]?.[1], table[2]?.[1], table[3]?.[1], table[3]?.[3]], [0.5, 0, 0, 0], JSON.stringify(table[0]));
  });
});

// Rows enough that a walk toward a separated count fit's optimum, step by step, would take seconds.
const SEPARATED_ROWS = 5000;
const SEPARATED_COUNT_CYCLE = 7;

describe("countsSeparate: a column nonzero, of one sign, only at weighted zero counts", () => {
  it("is true for one sign of x at zero counts only, whatever the sign", () => {
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 0, 2]), true);
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [-1, 0, -0.5]), true);
  });

  it("is false where a positive count shares the column, or x takes both signs", () => {
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 1, 2]), false);
    assert.equal(countsSeparate([0, 3, 0], [1, 1, 1], [1, 0, -2]), false);
  });

  it("is false for a column of zeros, an empty one, or one whose rows all weigh 0", () => {
    assert.equal(countsSeparate([0, 3], [1, 1], [0, 0]), false);
    assert.equal(countsSeparate([], [], []), false);
    assert.equal(countsSeparate([0, 3], [0, 0], [1, 1]), false);
  });

  it("ignores a row of weight 0, and is false for a negative weight or a non-number count", () => {
    assert.equal(countsSeparate([0, 3], [1, 0], [1, 1]), true);
    assert.equal(countsSeparate([0, 0], [1, -1], [1, 1]), false);
    assert.equal(countsSeparate([0, Number.NaN], [1, 1], [1, 1]), false);
  });

  it("answers #NUM! at once for many rows of a column separated on zero counts, both formulas, and fits a control", () => {
    const rows = Array.from({ length: SEPARATED_ROWS }, (_, at) => (at % 2 === 0 ? [0, 1] : [1 + (at % SEPARATED_COUNT_CYCLE), 0]));
    const control = rows.map((pair, at) => (at === 0 ? [2, 1] : pair));
    [`POISSON.REG(A1:A${SEPARATED_ROWS},B1:B${SEPARATED_ROWS})`, `GLM(A1:A${SEPARATED_ROWS},B1:B${SEPARATED_ROWS},"poisson","log")`].forEach((formula) => {
      assert.deepEqual(spilledBeside(`=${formula}`, rows)[0], ["#NUM!"], formula);
      assert.equal(typeof spilledBeside(`=${formula}`, control).find((line) => line[0] === "x1")?.[1], "number", formula);
    });
  });
});

describe("GLM's systems solved as they stand before any shift", () => {
  it("fits repeated rows of trials near the largest double in every unit of x", () => {
    REPEATED_TRIALS_SCALES.forEach((scale) => {
      const rows = [0, 1].map(() => [REPEATED_TRIALS / 2, scale, REPEATED_TRIALS]);
      const [share, error] = slopeRow(`=GLM(A1:A2,B1:B2,"binomial","identity",FALSE,,,C1:C2)`, rows).slice(1, 3);
      const expected = 0.5 / scale;
      assert.ok(isNear(share, expected) && isNear(error, Math.sqrt(0.25 / (2 * REPEATED_TRIALS)) / scale), `${scale}: ${share}, ${error}`);
    });
  });

  it("solves a mixed system as it stands where it can, so no common shift erases a far smaller block", () => {
    const gaussian = spilledBeside(`=GLM(A1:A4,B1:C4,"gaussian","identity",FALSE)`, FAR_GAUSSIAN_ROWS);
    assert.ok(isNear(gaussian.find((row) => row[0] === "x2")?.[1], 1), JSON.stringify(gaussian));
    const logit = spilledBeside(`=GLM(A1:A4,B1:D4,"binomial","logit",FALSE,,,E1:E4)`, FRACTIONAL_TRIALS_ROWS);
    const logitRows = ["x1", "x2", "x3"].map((name) => logit.find((row) => row[0] === name) ?? []);
    const near = (value: CellValue | undefined, reference: number): boolean =>
      typeof value === "number" && Math.abs(value - reference) <= MIXED_TOLERANCE * reference;
    assert.ok(
      logitRows.every((row, j) => row[1] === 0 && near(row[2], FRACTIONAL_TRIALS_ERRORS[j] ?? 0)),
      JSON.stringify(logit),
    );
    const identity = spilledBeside(`=GLM(A1:A4,B1:D4,"binomial","identity",FALSE,,,E1:E4)`, IDENTITY_TRIALS_ROWS);
    const [x1 = [], x2 = [], x3 = []] = ["x1", "x2", "x3"].map((name) => identity.find((row) => row[0] === name));
    assert.ok(isNear(x1[1], 0.5) && isNear(x2[1], 0.5) && x3[1] === 0 && isNear(x3[2], IDENTITY_TRIALS_X3_ERROR), JSON.stringify(identity));
  });
});

describe("GLM's errors restored after their root", () => {
  it("answers Gaussian identity's SE, half the outcomes' range over |s|, where the variance passes the doubles", () => {
    ROOTED_CASES.forEach(([ys, scale]) => {
      const [, coefficient, error, z] = slopeRow(
        `=GLM(A1:A2,B1:B2,"gaussian","identity",FALSE)`,
        ys.map((y) => [y, scale]),
      );
      const [low = 0, high = 0] = ys;
      const expected = (high - low) / 2 / scale;
      assert.ok(isNear(error, expected) && isNear(z, (low + high) / 2 / scale / expected), `${scale}: ${coefficient}, ${error}, ${z}`);
    });
  });
});
