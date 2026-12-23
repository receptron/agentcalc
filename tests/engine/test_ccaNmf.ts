// CCA and NMF, which Excel and Google Sheets do not have. Checked against scikit-learn's CCA and
// NMF(init="nndsvd", solver="cd") (fixtures/cca-nmf-reference.json, from tests/tools/generate_cca_nmf_reference.py),
// signs included. Then the argument rules both ways, and generated properties, which print their seed; rerun
// them with CCA_NMF_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import {
  between,
  expectClose,
  expectTwoBlockCase,
  exactSpill,
  firstCell,
  isCells,
  isTwoBlockCase,
  keptRows,
  numbersOf,
  rangeAt,
  spilledBlock,
  twoBlockPart,
  yWidthOf,
  type Cells,
  type TwoBlockCase,
} from "./latentSheet.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";
import { CCA_METHOD, countBound, PLS_METHOD } from "../../src/engine/functions/pls-math.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

// Both sides run the same steps and stopping rules; they differ by summation order and SVD routine only.
const REFERENCE_TOLERANCE = 1e-9;
// Generated properties compare the engine with itself or with LINEST, through different arithmetic.
const PROPERTY_TOLERANCE = 1e-7;
// scikit-learn's NMF max_iter: a fit that reaches it ran out of sweeps.
const MAX_SWEEPS = 200;
// The fixtures' widest Y block, and so their largest count.
const MAX_TARGETS = 3;

interface CcaCase extends TwoBlockCase {
  correlations: number[];
}

interface NmfCase {
  kind: "nmf";
  data: Cells;
  kept: number[];
  count: number;
  weights: number[][];
  components: number[][];
  error: number;
  sweeps: number;
}

const isPlainCcaCase = isTwoBlockCase("cca");
const isCcaCase = (value: unknown): value is CcaCase => isPlainCcaCase(value) && isNumbers(field(value, "correlations"));

const isNmfCase = (value: unknown): value is NmfCase =>
  isObject(value) &&
  field(value, "kind") === "nmf" &&
  isCells(field(value, "data")) &&
  isNumbers(field(value, "kept")) &&
  ["count", "error", "sweeps"].every((name) => typeof field(value, name) === "number") &&
  ["weights", "components"].every((name) => isMatrix(field(value, name)));

const isAnyCase = (value: unknown): value is CcaCase | NmfCase => isCcaCase(value) || isNmfCase(value);
const CASES = referenceCases("cca-nmf-reference.json", isAnyCase);
const CCA_CASES = CASES.filter(isCcaCase);
const NMF_CASES = CASES.filter(isNmfCase);

const widthOf = ({ data }: NmfCase): number => data[0]?.length ?? 0;
const nmfFormula = (reference: NmfCase, part: string): string =>
  `=NMF(${rangeAt(0, widthOf(reference), reference.data.length)}, ${reference.count}, "${part}")`;
const nmfPart = (reference: NmfCase, part: string, height: number, width: number): CellValue[][] =>
  exactSpill(nmfFormula(reference, part), reference.data, height, width);

function expectNmfCase(reference: NmfCase, index: number): void {
  const label = `NMF case ${index}`;
  const [height, width, count] = [reference.data.length, widthOf(reference), reference.count];
  expectClose(keptRows(nmfPart(reference, "weights", height, count), reference), reference.weights, REFERENCE_TOLERANCE, `${label} weights`);
  expectClose(nmfPart(reference, "components", count, width), reference.components, REFERENCE_TOLERANCE, `${label} components`);
  expectClose(nmfPart(reference, "reconstruction_error", 1, 1), [[reference.error]], REFERENCE_TOLERANCE, `${label} error`);
}

describe("CCA against scikit-learn's CCA", () => {
  it("answers each case's coefficients, predictions, scores, weights and loadings", () => {
    CCA_CASES.forEach(expectTwoBlockCase("CCA", REFERENCE_TOLERANCE));
  });

  it("answers each case's canonical correlations", () => {
    CCA_CASES.forEach((reference, index) =>
      expectClose(twoBlockPart("CCA", reference, "correlations", 1, reference.count), [reference.correlations], REFERENCE_TOLERANCE, `CCA case ${index}`),
    );
  });

  it("covers one and several Y columns, several components and rows left out", () => {
    assert.ok(CCA_CASES.some((reference) => yWidthOf(reference) === 1));
    assert.ok(CCA_CASES.some((reference) => reference.count > 1));
    assert.ok(CCA_CASES.some((reference) => reference.count === MAX_TARGETS));
    assert.ok(CCA_CASES.some((reference) => reference.kept.length < reference.x.length));
  });
});

describe("NMF against scikit-learn's NMF", () => {
  it("answers each case's weights, components and reconstruction error", () => {
    NMF_CASES.forEach(expectNmfCase);
  });

  it("covers several components, zeros in the data, rows left out, and fits that settle or run out of sweeps", () => {
    assert.ok(NMF_CASES.some((reference) => reference.count > 1));
    assert.ok(NMF_CASES.some(({ data }) => data.flat().includes(0)));
    assert.ok(NMF_CASES.some((reference) => reference.kept.length < reference.data.length));
    assert.ok(NMF_CASES.some(({ sweeps }) => sweeps < MAX_SWEEPS));
    assert.ok(NMF_CASES.some(({ sweeps }) => sweeps === MAX_SWEEPS));
  });
});

// X: two columns; Y: a constant column, then one that varies. Rows 1-8.
const BLOCKS: StoredCellValue[][] = [
  [1, 2, 3, 1.2],
  [2, 1, 3, 2.1],
  [3, 5, 3, 2.9],
  [4, 3, 3, 4.2],
  [5, 8, 3, 5.1],
  [6, 4, 3, 5.8],
  [7, 7, 3, 7.2],
  [8, 6, 3, 7.9],
];
const X = "S!A1:B8";
// `pseudoInverse` would solve against a rows × rows identity, this many squared cells.
const MANY_ROWS = 20_000;
// scikit-learn's NNDSVD start floor: entries below it are set to 0.
const START_FLOOR = 1e-6;
// scikit-learn 1.10.0's canonical correlation where both means round from 2^52 + 1/2 to 2^52.
const ROUNDED_MEAN_CORRELATION = -0.5;
// scikit-learn 1.10.0's canonical correlation for the small-covariance table, 1/√26.
const SMALL_COVARIANCE_CORRELATION = 0.19611613513818407;
// Products of ±2^43 cancelling to 4, with more zero rows than 2^43·ε allows if every row counted as a rounding.
const CANCELLING_POWER = 43;
const ZERO_ROWS = 1021;
const REPEATED_WEAKER_STARTS = 254;
const WEAKER_PAIR_CORRELATION = 0.5;
// Y's first column is orthogonal to X; the second starts in a weaker pair, the third in the strongest.
const DISTINCT_PAIRS = [
  [-1, 0, 1, 0, -1],
  [0, 0, -2, 0, 0],
  [1, 0, 1, 0, 1],
  [0, -1, 0, -1, 0],
  [0, 0, 0, 1, 0],
  [0, 1, 0, 0, 0],
];
// Four rows of ±2^40 products whose covariance survives only in the Y columns' difference, repeated.
const REPEATED_POWER = 40;
const REPEATS = 4096;
// Two blocks whose columns differ by ±2 beneath a shared ±2^27; and ±2^46 products beside all-zero X columns.
const SHARED_POWER = 27;
const PADDED_POWER = 46;
const Y = "S!C1:D8";

describe("CCA's arguments", () => {
  it("answers #NUM! for a count below 1 or past the rows, X's columns or Y's columns", () => {
    assert.equal(firstCell(`=CCA(${X}, ${Y}, 0)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=CCA(${X}, S!D1:D8, 2)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=CCA(${X}, ${Y}, 3)`, BLOCKS), "#NUM!");
    assert.equal(firstCell(`=CCA(S!A1:A8, ${Y}, 2)`, BLOCKS), "#NUM!");
    assert.equal(typeof firstCell(`=CCA(${X}, ${Y}, 1.9)`, BLOCKS), "number");
  });

  it("bounds the count by the rows or X's columns, whichever are fewest, and leaves Y's columns out of PLS's bound", () => {
    const twoRows = [
      [1, 2, 3],
      [4, 5, 7],
    ];
    assert.equal(countBound(twoRows, 3, CCA_METHOD), 2);
    assert.equal(countBound(twoRows, 1, CCA_METHOD), 1);
    assert.equal(countBound(twoRows, 1, PLS_METHOD), 2);
    assert.equal(countBound([], 3, CCA_METHOD), 0);
    assert.equal(countBound([[1], [2], [3]], 2, CCA_METHOD), 1);
    assert.equal(countBound([[1], [2], [3]], 2, PLS_METHOD), 1);
    const sheet = [
      [1, 2, 3, 2, 9, 4],
      [4, 5, 7, 1, 3, 8],
    ];
    assert.equal(firstCell("=CCA(S!A1:C2, S!D1:F2, 3)", sheet), "#NUM!");
  });

  it("answers #N/A for blocks of different heights, #VALUE! for an unknown part, #DIV/0! for one row", () => {
    assert.equal(firstCell(`=CCA(${X}, S!C1:D7, 1)`, BLOCKS), "#N/A");
    assert.equal(firstCell(`=CCA(${X}, ${Y}, 1, "loadings")`, BLOCKS), "#VALUE!");
    assert.equal(firstCell(`=CCA(S!A1:B1, S!C1:D1, 1)`, BLOCKS), "#DIV/0!");
  });

  it("answers a constant Y column's coefficients as 0, as scikit-learn does, and #NUM! for a Y that never varies", () => {
    expectClose(
      exactSpill(`=CCA(${X}, ${Y}, 1)`, BLOCKS, 3, 2),
      [
        [3, 0.07947691681501556],
        [0, 0.9779708979583142],
        [0, 0.015478676082793427],
      ],
      REFERENCE_TOLERANCE,
      "constant Y column",
    );
    assert.equal(firstCell(`=CCA(${X}, S!C1:C8, 1)`, BLOCKS), "#NUM!");
  });
});

describe("CCA's leading pair from awkward starts and many rows", () => {
  it("finds the leading pair when Y's first column is exactly orthogonal to X, as scikit-learn's rounding does", () => {
    const sheet = [
      [-1, 1, -1],
      [0, -2, 0],
      [1, 1, 1],
    ];
    assert.equal(firstCell('=CCA(S!A1:A3, S!B1:C3, 1, "correlations")', sheet), 1);
    expectClose(
      spilledBlock('=CCA(S!A1:A3, S!B1:C3, 1, "predictions")', sheet, 3, 2),
      [
        [0, -1],
        [0, 0],
        [0, 1],
      ],
      REFERENCE_TOLERANCE,
      "predictions",
    );
    assert.equal(firstCell("=PLS(S!A1:A3, S!B1:C3, 1)", sheet), "#NUM!");
    assert.equal(firstCell('=CCA(S!A1:A3, S!B1:B3, 1, "correlations")', sheet), "#NUM!");
  });
});

describe("CCA's start where the covariance is near rounding", () => {
  it("keeps a small real covariance, however far below the columns' own scale", () => {
    const sheet = [
      [0, 1e11, 1e11],
      [0, -1e11, -1e11],
      [1, 8, -8],
      [-1, -8, 8],
      [0, 40, -40],
      [0, -40, 40],
    ];
    expectClose([[firstCell('=CCA(S!A1:A6, S!B1:C6, 1, "correlations")', sheet)]], [[SMALL_COVARIANCE_CORRELATION]], REFERENCE_TOLERANCE, "correlation");
  });

  it("keeps a covariance far below the products' magnitudes whatever zero rows follow", () => {
    const large = 2 ** CANCELLING_POWER;
    const rows = [
      [1, large + 1],
      [-1, large - 1],
      [1, -large + 1],
      [-1, -large - 1],
    ];
    const padded = [...rows, ...Array.from({ length: ZERO_ROWS }, () => [0, 0])];
    const formula = (height: number): string => `=CCA(S!A1:A${height}, S!B1:B${height}, 1, "x_weights")`;
    assert.equal(typeof firstCell(formula(rows.length), rows), "number");
    assert.equal(typeof firstCell(formula(padded.length), padded), "number");
  });

  it("keeps a covariance far below the products' magnitudes however many times the rows repeat", () => {
    const large = 2 ** REPEATED_POWER;
    const rows = [
      [1, large + 1025, large - 1025],
      [-1, large - 1025, large + 1025],
      [1, -large - 1023, -large + 1023],
      [-1, -large + 1023, -large - 1023],
    ];
    const repeated = [...Array.from({ length: REPEATS }, () => rows).flat(), [0, 0, 0]];
    const formula = (height: number): string => `=CCA(S!A1:A${height}, S!B1:C${height}, 1, "correlations")`;
    const once = firstCell(formula(rows.length), rows);
    const many = firstCell(formula(repeated.length), repeated);
    assert.equal(typeof once, "number");
    assert.equal(typeof many, "number");
  });
});

describe("CCA with no covariance at all", () => {
  it("answers #NUM! when every Y column projects onto X as exactly 0", () => {
    const order = [0, 3, 1, 4, 2, 5, 6, 7];
    const x = [1, 1, -1, 1, -1, 1, -1, -1];
    const y = [1e20, 1, -1, -1e20, 1, -1, 0, 0];
    const sheet = order.map((row) => [x[row] ?? 0, y[row] ?? 0]);
    assert.equal(firstCell('=CCA(S!A1:A8, S!B1:B8, 1, "x_weights")', sheet), "#NUM!");
  });

  it("keeps a direction both blocks share beneath a large common one", () => {
    const large = 2 ** SHARED_POWER;
    const sheet = [
      [large + 1, large - 1, large + 1, large - 1],
      [large - 1, large + 1, -large - 1, -large + 1],
      [-large + 1, -large - 1, -large + 1, -large - 1],
      [-large - 1, -large + 1, large - 1, large + 1],
    ];
    expectClose([[firstCell('=CCA(S!A1:B4, S!C1:D4, 1, "correlations")', sheet)]], [[1]], REFERENCE_TOLERANCE, "correlation");
  });

  it("answers the same weights with three all-zero X columns appended", () => {
    const large = 2 ** PADDED_POWER;
    const y = [large + 1, large - 1, -large + 1, -large - 1];
    const x = [1, -1, 1, -1];
    const plain = firstCell(
      '=CCA(S!A1:A4, S!B1:B4, 1, "x_weights")',
      x.map((value, row) => [value, y[row] ?? 0]),
    );
    const padded = x.map((value, row) => [value, 0, 0, 0, y[row] ?? 0]);
    assert.equal(typeof plain, "number");
    assert.equal(firstCell('=CCA(S!A1:D4, S!E1:E4, 1, "x_weights")', padded), plain);
  });

  it("keeps the most correlated pair when the later columns start from different pairs", () => {
    assert.equal(firstCell('=CCA(S!A1:B6, S!C1:E6, 1, "correlations")', DISTINCT_PAIRS), 1);
  });

  it("tries every later column of a wide Y, finding the strongest pair from the last", () => {
    const wide = (withLast: boolean): number[][] =>
      DISTINCT_PAIRS.map(([a = 0, b = 0, c = 0, d = 0, e = 0]) => [
        a,
        b,
        c,
        ...Array.from({ length: REPEATED_WEAKER_STARTS }, () => d),
        ...(withLast ? [e] : []),
      ]);
    assert.equal(firstCell('=CCA(S!A1:B6, S!C1:IX6, 1, "correlations")', wide(true)), 1);
    assert.equal(firstCell('=CCA(S!A1:B6, S!C1:IW6, 1, "correlations")', wide(false)), WEAKER_PAIR_CORRELATION);
  });
});

describe("CCA's pair as scikit-learn's NIPALS reaches it", () => {
  it("stays in the pair its start lies in, and leaves out a direction below the pseudo-inverse's cut, as scikit-learn", () => {
    const invariant = [
      [-1, 0, -1, 0],
      [1, 0, 1, 0],
      [0, -1, 0, -1],
      [0, 1, 0, 1],
      [0, 0, -1, 0],
      [0, 0, 1, 0],
    ];
    const belowCut = [
      [1, 1, 1],
      [-1, -1, -1],
      [1e-11, -1e-11, 1],
      [-1e-11, 1e-11, -1],
    ];
    const correlations = [firstCell('=CCA(S!A1:B6, S!C1:D6, 1, "correlations")', invariant), firstCell('=CCA(S!A1:B4, S!C1:C4, 1, "correlations")', belowCut)];
    expectClose([correlations], [[Math.SQRT1_2, Math.SQRT1_2]], REFERENCE_TOLERANCE, "correlations");
  });

  it("answers a negatively associated pair's canonical correlation as 1", () => {
    assert.equal(firstCell('=CCA({1;2;3}, {3;2;1}, 1, "correlations")', []), 1);
  });

  it("centres on rounded means as scikit-learn does, so one Y column near 2^52 can correlate negatively", () => {
    const low = 2 ** 52;
    const high = low + 1;
    const xs = [low, high, low, high, low, high, low, high];
    const ys = [low, high, high, low, high, low, high, low];
    const sheet = xs.map((value, row) => [value, ys[row] ?? 0]);
    const correlation = Number(firstCell('=CCA(S!A1:A8, S!B1:B8, 1, "correlations")', sheet));
    assert.ok(Math.abs(correlation - ROUNDED_MEAN_CORRELATION) <= REFERENCE_TOLERANCE, String(correlation));
  });

  it("fits many rows without a rows × rows identity", () => {
    const rows = Array.from({ length: MANY_ROWS }, (_, index) => [index, 2 * index + (index % 2)]);
    const correlation = Number(firstCell(`=CCA(S!A1:A${MANY_ROWS}, S!B1:B${MANY_ROWS}, 1, "correlations")`, rows));
    assert.ok(Math.abs(correlation - 1) <= PROPERTY_TOLERANCE, String(correlation));
  });
});

const TABLE: StoredCellValue[][] = [
  [0, 1, 2],
  [1, 0, 3],
  [2, 3, 0],
];

describe("NMF's arguments", () => {
  it("answers #NUM! for a negative number or a count below 1 or past the rows or columns, #VALUE! for an unknown part", () => {
    assert.equal(firstCell("=NMF({1,2;3,-1}, 1)", []), "#NUM!");
    assert.equal(firstCell("=NMF({1,2;3,1}, 0)", []), "#NUM!");
    assert.equal(firstCell("=NMF({1,2;2,3}, 3)", []), "#NUM!");
    assert.equal(firstCell("=NMF({1,2,3}, 2)", []), "#NUM!");
    assert.equal(firstCell("=NMF({1;2;3}, 2)", []), "#NUM!");
    assert.equal(firstCell('=NMF({1,2;3,1}, 1, "h")', []), "#VALUE!");
    assert.equal(firstCell("=NMF({1,2;3,#N/A}, 1)", []), "#N/A");
  });

  it("leaves out a row holding a blank or text, answering it blank", () => {
    const rows: StoredCellValue[][] = [
      [1, 2],
      ["", 3],
      [3, 1],
      [2, 2],
    ];
    const answer = exactSpill("=NMF(S!A1:B4, 1)", rows, 4, 1);
    assert.equal(answer[1]?.[0], "");
    assert.ok([0, 2, 3].every((row) => typeof answer[row]?.[0] === "number"));
  });
});

describe("NMF on degenerate tables", () => {
  it("answers an all-zero table with zero factors, and a rank-one table's second component as zeros", () => {
    assert.deepEqual(exactSpill("=NMF({0,0;0,0;0,0}, 2)", [], 3, 2), [
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    assert.deepEqual(exactSpill('=NMF({0,0;0,0;0,0}, 2, "components")', [], 2, 2), [
      [0, 0],
      [0, 0],
    ]);
    expectClose(
      exactSpill("=NMF({1,2;2,4;3,6}, 2)", [], 3, 2),
      [
        [0.7730551756939451, 0],
        [1.5461103513878902, 0],
        [2.3191655270818354, 0],
      ],
      REFERENCE_TOLERANCE,
      "rank one weights",
    );
    expectClose(
      exactSpill('=NMF({1,2;2,4;3,6}, 2, "components")', [], 2, 2),
      [
        [1.2935687276168022, 2.5871374552336044],
        [0, 0],
      ],
      REFERENCE_TOLERANCE,
      "rank one",
    );
  });

  it("breaks a symmetric table's tie between sections as scikit-learn's strict comparison takes an exact one", () => {
    expectClose(
      exactSpill("=NMF(S!A1:C3, 2)", TABLE, 3, 2),
      [
        [0.3282911450991011, 1.0427251009906067],
        [0.13798291442829377, 1.6737472401926958],
        [1.681275709649832, 0.0011275388357673605],
      ],
      REFERENCE_TOLERANCE,
      "symmetric table",
    );
  });
});

// A power of two whose scaling every step of the descent carries exactly.
const POWER_SHIFT = 300;
// At this scale a sweep's summed violation would pass the largest number while each product stays finite.
const VIOLATION_OVERFLOW_SCALE = 3e205;
// A component at 2^-36 beside one at 2^682: the second's violations are over 2^1000 below the first sweep's largest.
const LARGE_COMPONENT_POWER = 682;
const SMALL_COMPONENT_POWER = -36;
// Close enough that the old fixed scaling kept the small component's violations.
const NEARER_COMPONENT_POWER = 100;
// Entries this large make the descent's products pass the largest number.
const OVERFLOWING_ENTRY = 2 ** 1000;
// One row of 1,016 entries (A1:AMB1): the small ones round away in the target but add to the gram sum, so the
// first gram-times-weight product overflows while the target stays finite.
const GRADIENT_OVERFLOW_SCALE = 0.396850262992045;
const GRADIENT_OVERFLOW_POWER = 682;
const LEADING_LARGE = 9;
const SMALL_ENTRIES = 1000;
const TRAILING_LARGE = 7;
const SMALL_SHARE = 2.7e-8;

describe("NMF scaled toward the largest number", () => {
  it("answers a table scaled by 2^300 with factors scaled by 2^150 exactly, and its error by 2^300", () => {
    const rows = [
      [1, 2],
      [3, 1],
    ];
    const scaled = rows.map((row) => row.map((value) => value * 2 ** POWER_SHIFT));
    const plain = numbersOf(exactSpill("=NMF(S!A1:B2, 1)", rows, 2, 1));
    assert.deepEqual(
      numbersOf(exactSpill("=NMF(S!A1:B2, 1)", scaled, 2, 1)),
      plain.map((row) => row.map((value) => value * 2 ** (POWER_SHIFT / 2))),
    );
    const components = numbersOf(exactSpill('=NMF(S!A1:B2, 1, "components")', rows, 1, 2));
    assert.deepEqual(
      numbersOf(exactSpill('=NMF(S!A1:B2, 1, "components")', scaled, 1, 2)),
      components.map((row) => row.map((value) => value * 2 ** (POWER_SHIFT / 2))),
    );
    const error = Number(firstCell('=NMF(S!A1:B2, 1, "reconstruction_error")', rows));
    assert.equal(firstCell('=NMF(S!A1:B2, 1, "reconstruction_error")', scaled), error * 2 ** POWER_SHIFT);
  });

  it("descends a table whose summed violation would pass the largest number as it descends the table unscaled", () => {
    const rows = [
      [0.95, 0.05],
      [0.05, 0.95],
    ];
    const scaled = rows.map((row) => row.map((value) => value * VIOLATION_OVERFLOW_SCALE));
    const plain = numbersOf(exactSpill("=NMF(S!A1:B2, 2)", rows, 2, 2));
    const scaledBack = numbersOf(exactSpill("=NMF(S!A1:B2, 2)", scaled, 2, 2)).map((row) => row.map((value) => value / Math.sqrt(VIOLATION_OVERFLOW_SCALE)));
    expectClose(scaledBack, plain, PROPERTY_TOLERANCE, "weights scaled back");
  });

  it("keeps descending a small component beside a large one, as it does beside a smaller large one", () => {
    const small = 2 ** SMALL_COMPONENT_POWER;
    const table = (power: number): number[][] => [
      [2 ** power, 0, 0],
      [0, small, small / 2],
      [0, 0, small / 2],
    ];
    const weights = (power: number): number[][] => numbersOf(exactSpill("=NMF(S!A1:C3, 2)", table(power), 3, 2));
    const nearer = weights(NEARER_COMPONENT_POWER);
    assert.ok((nearer[2]?.[1] ?? 0) > 0);
    assert.deepEqual(
      weights(LARGE_COMPONENT_POWER),
      nearer.map((row, r) => (r === 0 ? row.map((value) => value * 2 ** ((LARGE_COMPONENT_POWER - NEARER_COMPONENT_POWER) / 2)) : row)),
    );
  });
});

describe("NMF near the edges of double precision", () => {
  it("answers 1E200 entries, with a finite error where scikit-learn's overflows", () => {
    expectClose(
      exactSpill('=NMF({1E200,2E200;3E200,1E200}, 1, "components")', [], 1, 2),
      [[1.6180339887498955e100, 1.0000000000000002e100]],
      REFERENCE_TOLERANCE,
      "1E200",
    );
    const error = firstCell('=NMF({1E200,2E200;3E200,1E200}, 1, "reconstruction_error")', []);
    assert.ok(typeof error === "number" && Number.isFinite(error) && error > 1e199, String(error));
  });

  it("answers #NUM! for every part when the descent's products pass the largest number, as scikit-learn's overflow", () => {
    const rows = [
      [OVERFLOWING_ENTRY, 0],
      [0, 1],
    ];
    ["weights", "components", "reconstruction_error"].forEach((part) => assert.equal(firstCell(`=NMF(S!A1:B2, 1, "${part}")`, rows), "#NUM!", part));
  });

  it("answers #NUM! for every part when a gradient passes the largest number though its products do not", () => {
    const large = GRADIENT_OVERFLOW_SCALE * 2 ** GRADIENT_OVERFLOW_POWER;
    const row = [
      ...Array.from({ length: LEADING_LARGE }, () => large),
      ...Array.from({ length: SMALL_ENTRIES }, () => large * SMALL_SHARE),
      ...Array.from({ length: TRAILING_LARGE }, () => large),
    ];
    ["weights", "components", "reconstruction_error"].forEach((part) => assert.equal(firstCell(`=NMF(S!A1:AMB1, 1, "${part}")`, [row]), "#NUM!", part));
  });

  it("keeps a weight far below the largest entry, as scikit-learn's descent finds it", () => {
    const factors = exactSpill("=NMF(S!A1:A2, 1)", [[2 ** 600], [2 ** -500]], 2, 1);
    assert.deepEqual(factors, [[2 ** 300], [2 ** -800]]);
  });

  it("counts a residual entry far below the largest", () => {
    const rows = [
      [2 ** 500, 0],
      [0, 2 ** -700],
    ];
    const error = Number(firstCell('=NMF(S!A1:B2, 1, "reconstruction_error")', rows));
    assert.ok(Math.abs(error / 2 ** -700 - 1) <= PROPERTY_TOLERANCE, String(error));
  });

  it("answers 1E-200 entries with zero factors, as scikit-learn's start floor of 1E-6 leaves them, and the table's own norm as the error", () => {
    assert.deepEqual(exactSpill('=NMF({1E-200,2E-200;3E-200,1E-200}, 1, "components")', [], 1, 2), [[0, 0]]);
    assert.deepEqual(exactSpill("=NMF({1E-200,2E-200;3E-200,1E-200}, 1)", [], 2, 1), [[0], [0]]);
    const error = Number(firstCell('=NMF({1E-200,2E-200;3E-200,1E-200}, 1, "reconstruction_error")', []));
    assert.ok(Math.abs(error / (Math.sqrt(15) * 1e-200) - 1) <= PROPERTY_TOLERANCE, String(error));
  });

  it("keeps a start entry at exactly 1E-6 and zeroes one below it, as scikit-learn's strict floor", () => {
    assert.deepEqual(exactSpill("=NMF({1E-12}, 1)", [], 1, 1), [[START_FLOOR]]);
    assert.deepEqual(exactSpill('=NMF({1E-12}, 1, "components")', [], 1, 1), [[START_FLOOR]]);
    assert.deepEqual(exactSpill("=NMF({9E-13}, 1)", [], 1, 1), [[0]]);
    assert.deepEqual(exactSpill('=NMF({9E-13}, 1, "components")', [], 1, 1), [[0]]);
  });
});

const baseSeed = Number(process.env["CCA_NMF_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 10;
const MAX_COLUMNS = 4;
const EXTRA_ROWS = 10;
// Generated cells are whole hundredths in [0, 10], shifted to [-5, 5] for CCA's blocks.
const CELL_RANGE = 10;
const CELL_STEPS = 100;
const HALF_RANGE = CELL_RANGE / 2;

const randomTable = (random: Random, rows: number, columns: number, shift: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.round(random() * CELL_RANGE * CELL_STEPS) / CELL_STEPS - shift));
const near = (actual: number, expected: number, scale = 1): boolean => Math.abs(actual - expected) <= PROPERTY_TOLERANCE * Math.max(scale, Math.abs(expected));

/** X's columns, then Y's: each Y column a mix of X's plus noise, so the blocks correlate. */
function randomBlocks(random: Random, rows: number, columns: number, targets: number): number[][] {
  const x = randomTable(random, rows, columns, HALF_RANGE);
  const noise = randomTable(random, rows, targets, HALF_RANGE);
  return x.map((row, r) => [
    ...row,
    ...(noise[r] ?? []).map((value, t) => value + row.reduce((sum, entry, c) => sum + entry * ((c + t) % 2 === 0 ? 1 : -1), 0)),
  ]);
}

function expectCcaPredictions(sheet: number[][], columns: number, targets: number, count: number): void {
  const [xRange, yRange] = [rangeAt(0, columns, sheet.length), rangeAt(columns, targets, sheet.length)];
  const [intercept = [], ...slopes] = numbersOf(spilledBlock(`=CCA(${xRange}, ${yRange}, ${count})`, sheet, columns + 1, targets));
  const predictions = numbersOf(spilledBlock(`=CCA(${xRange}, ${yRange}, ${count}, "predictions")`, sheet, sheet.length, targets));
  sheet.forEach((row, r) =>
    intercept.forEach((base, t) => {
      const expected = row.slice(0, columns).reduce((sum, value, c) => sum + value * (slopes[c]?.[t] ?? 0), base);
      assert.ok(near(predictions[r]?.[t] ?? 0, expected), `prediction ${r}, ${t}`);
    }),
  );
  const correlations = numbersOf(spilledBlock(`=CCA(${xRange}, ${yRange}, ${count}, "correlations")`, sheet, 1, count))[0] ?? [];
  correlations.forEach((value) => assert.ok(Math.abs(value) <= 1, `correlation ${value}`));
}

/** With one Y column, the canonical correlation is the multiple correlation R: √ of LINEST's R². */
function expectMultipleCorrelation(sheet: number[][], columns: number): void {
  const [xRange, yRange] = [rangeAt(0, columns, sheet.length), rangeAt(columns, 1, sheet.length)];
  const canonical = Number(firstCell(`=CCA(${xRange}, ${yRange}, 1, "correlations")`, sheet));
  const rSquared = numbersOf(spilledBlock(`=INDEX(LINEST(${yRange}, ${xRange}, TRUE, TRUE), 3, 1)`, sheet, 1, 1))[0]?.[0] ?? 0;
  assert.ok(near(canonical, Math.sqrt(rSquared)), `${canonical} vs √${rSquared}`);
}

function expectNmfConsistent(table: number[][], count: number): void {
  const range = rangeAt(0, table[0]?.length ?? 0, table.length);
  const weights = numbersOf(spilledBlock(`=NMF(${range}, ${count})`, table, table.length, count));
  const components = numbersOf(spilledBlock(`=NMF(${range}, ${count}, "components")`, table, count, table[0]?.length ?? 0));
  [...weights, ...components].flat().forEach((value) => assert.ok(value >= 0, `factor ${value}`));
  const residual = table.flatMap((row, r) => row.map((value, c) => value - (weights[r] ?? []).reduce((sum, w, k) => sum + w * (components[k]?.[c] ?? 0), 0)));
  const error = Number(firstCell(`=NMF(${range}, ${count}, "reconstruction_error")`, table));
  assert.ok(near(error, Math.hypot(...residual), Math.hypot(...table.flat())), `error ${error}`);
}

describe(`generated tables (seed ${baseSeed}; rerun with CCA_NMF_SEED=${baseSeed})`, () => {
  it("gives CCA predictions equal to intercept + X·coefficients, and correlations within [-1, 1]", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const [columns, targets] = [between(random, 1, MAX_COLUMNS), between(random, 1, 3)];
      const sheet = randomBlocks(random, between(random, columns + targets + 2, columns + targets + EXTRA_ROWS), columns, targets);
      expectCcaPredictions(sheet, columns, targets, between(random, 1, Math.min(columns, targets)));
    });
  });

  it("gives one Y column's canonical correlation equal to the multiple correlation R", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach(() => {
      const columns = between(random, 1, MAX_COLUMNS);
      expectMultipleCorrelation(randomBlocks(random, between(random, columns + 3, columns + EXTRA_ROWS), columns, 1), columns);
    });
  });

  it("gives NMF factors that are non-negative, and an error equal to the norm of data − W·H", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: TRIALS }).forEach(() => {
      const [rows, columns] = [between(random, 2, EXTRA_ROWS), between(random, 2, MAX_COLUMNS + 2)];
      expectNmfConsistent(randomTable(random, rows, columns, 0), between(random, 1, Math.min(rows, columns)));
    });
  });
});
