// IV2SLS and PANELOLS, which Excel does not have. Checked against linearmodels
// (fixtures/iv-panel-reference.json, from tests/tools/generate_iv_panel_reference.py), the argument rules
// both ways, the pure rules, and generated properties. Generated cases print their seed; rerun one with
// IV_PANEL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases, type SummaryCase } from "./summaryTable.ts";
import { demeaned, isAbsorbed, isNested, withinTransform } from "../../src/engine/functions/panel-within-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const cases = summaryCases("iv-panel-reference.json");
const casesOf = (name: string): SummaryCase[] => cases.filter(({ formula }) => formula.startsWith(`=${name}(`));

describe("against linearmodels", () => {
  it("answers IV2SLS's and PANELOLS's summaries for every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected));
  });

  it("covers every cov_type of each, no exog, no constant, headers, each set of effects, a group column and the rank limit", () => {
    ["unadjusted", "robust", "clustered"].forEach((type) => {
      assert.ok(
        casesOf("IV2SLS").some(({ formula }) => formula.includes(`"${type}"`)),
        type,
      );
      assert.ok(
        casesOf("PANELOLS").some(({ formula }) => formula.includes(`"${type}"`)),
        type,
      );
    });
    assert.ok(casesOf("IV2SLS").some(({ formula }) => formula.includes(",,")));
    assert.ok(casesOf("IV2SLS").some(({ formula }) => formula.includes(",FALSE,FALSE,")));
    ["TRUE,FALSE,FALSE", "FALSE,TRUE,FALSE", "TRUE,TRUE,FALSE", "FALSE,FALSE,FALSE", ',TRUE,"unadjusted"'].forEach((flags) =>
      assert.ok(
        casesOf("PANELOLS").some(({ formula }) => formula.includes(flags)),
        flags,
      ),
    );
    assert.ok(casesOf("PANELOLS").some(({ formula }) => /"clustered",[A-Z]/.test(formula)));
    assert.ok(cases.some(({ expected }) => expected.some((row) => row[1] === "#NUM!")));
  });
});

/** A small IV sheet: y, w (exog), x (endogenous), z1 and z2 (instruments), g (groups). */
const IV_ROWS: StoredCellValue[][] = [
  [3.1, 0.5, 1.2, 0.3, 1.1, "a"],
  [4.0, -0.2, 1.9, 1.0, 0.4, "a"],
  [1.2, 1.1, 0.1, -0.8, 0.2, "b"],
  [5.3, 0.4, 2.4, 1.4, 1.3, "b"],
  [2.2, -1.0, 0.9, 0.2, -0.5, "c"],
  [6.1, 0.8, 2.8, 1.9, 0.9, "c"],
  [0.7, -0.6, -0.2, -1.1, -0.3, "d"],
  [3.9, 0.1, 1.6, 0.7, 0.8, "d"],
];
const IV = "A1:A8,B1:B8,C1:C8,D1:E8";
const only = (code: string): CellValue[][] => [[code]];

describe("IV2SLS's arguments", () => {
  it("is #VALUE! when it has fewer instruments than endogenous columns (under-identified)", () => {
    assert.deepEqual(spilledBeside("=IV2SLS(A1:A8,B1:B8,C1:D8,E1:E8)", IV_ROWS), only("#VALUE!"));
  });

  it("is #NUM! for instruments collinear with exog, and for an endogenous column that duplicates exog", () => {
    const rows = IV_ROWS.map((row) => [...row.slice(0, 4), row[1] ?? 0, row[5] ?? ""]);
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV})`, rows), only("#NUM!"));
    assert.deepEqual(spilledBeside("=IV2SLS(A1:A8,B1:B8,B1:B8,D1:E8)", IV_ROWS), only("#NUM!"));
  });

  it("is #N/A for ranges of different heights, #VALUE! for text, and passes an error cell through", () => {
    assert.deepEqual(spilledBeside("=IV2SLS(A1:A8,B1:B8,C1:C7,D1:E8)", IV_ROWS), only("#N/A"));
    const text = IV_ROWS.map((row, index) => (index === 2 ? ["x", ...row.slice(1)] : row));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV})`, text), only("#VALUE!"));
    const failed = IV_ROWS.map((row, index) => (index === 2 ? [row[0] ?? 0, "=1/0", ...row.slice(2)] : row));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV})`, failed), only("#DIV/0!"));
  });

  it("is #VALUE! for clustered without groups, groups after another type, or a cov_type it does not know", () => {
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,"clustered")`, IV_ROWS), only("#VALUE!"));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,"robust",F1:F8)`, IV_ROWS), only("#VALUE!"));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,"HC1")`, IV_ROWS), only("#VALUE!"));
  });

  it("passes an error given as an option through, and is #VALUE! for an option of the wrong kind", () => {
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},1/0)`, IV_ROWS), only("#DIV/0!"));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,NA())`, IV_ROWS), only("#N/A"));
    assert.deepEqual(spilledBeside(`=PANELOLS(${PANEL},TRUE,FALSE,FALSE,1/0)`, PANEL_ROWS), only("#DIV/0!"));
    assert.deepEqual(spilledBeside(`=PANELOLS(${PANEL},"x")`, PANEL_ROWS), only("#VALUE!"));
  });

  it("is #DIV/0! for one cluster, and heads its statistic z", () => {
    const one = IV_ROWS.map((row) => [...row.slice(0, 5), "g"]);
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,"clustered",F1:F8)`, one), only("#DIV/0!"));
    assert.deepEqual(spilledBeside(`=IV2SLS(${IV})`, IV_ROWS)[0]?.slice(3, 5), ["z", "P>|z|"]);
  });
});

/** A small panel: y, x, entity, period. */
const PANEL_ROWS: StoredCellValue[][] = [
  [3.0, 1.0, "a", 1],
  [4.1, 2.0, "a", 2],
  [5.2, 3.1, "a", 3],
  [1.0, 0.2, "b", 1],
  [2.6, 1.1, "b", 2],
  [2.9, 1.9, "b", 3],
  [7.1, 4.0, "c", 1],
  [7.4, 4.2, "c", 2],
  [9.0, 5.5, "c", 3],
];
const PANEL = "A1:A9,B1:B9,C1:C9,D1:D9";

describe("PANELOLS's arguments", () => {
  it("is #NUM! for a regressor the entity effects absorb, as linearmodels' AbsorbingEffectError", () => {
    const rows = PANEL_ROWS.map((row) => [...row, row[2] === "a" ? 1 : row[2] === "b" ? 2 : 4]);
    assert.deepEqual(spilledBeside("=PANELOLS(A1:A9,E1:E9,C1:C9,D1:D9)", rows), only("#NUM!"));
    assert.deepEqual(spilledBeside("=PANELOLS(A1:A9,D1:D9,C1:C9,D1:D9,FALSE,TRUE)", PANEL_ROWS), only("#NUM!"));
  });

  it("is #VALUE! for time effects without a period column, #N/A for a short entity column, #VALUE! for a blank entity", () => {
    assert.deepEqual(spilledBeside("=PANELOLS(A1:A9,B1:B9,C1:C9,,TRUE,TRUE)", PANEL_ROWS), only("#VALUE!"));
    assert.deepEqual(spilledBeside("=PANELOLS(A1:A9,B1:B9,C1:C8,D1:D9)", PANEL_ROWS), only("#N/A"));
    const blank = PANEL_ROWS.map((row, index) => (index === 4 ? [row[0] ?? 0, row[1] ?? 0, "", row[3] ?? 0] : row));
    assert.deepEqual(spilledBeside(`=PANELOLS(${PANEL})`, blank), only("#VALUE!"));
  });

  it("is #NUM! with no residual degrees of freedom left, and heads its statistic t", () => {
    assert.deepEqual(spilledBeside("=PANELOLS(A1:A2,B1:B2,C1:C2,D1:D2)", PANEL_ROWS), only("#NUM!"));
    assert.deepEqual(spilledBeside(`=PANELOLS(${PANEL})`, PANEL_ROWS)[0]?.slice(3, 5), ["t", "P>|t|"]);
  });

  it("clusters by entity when no group column is given", () => {
    const rows = PANEL_ROWS.map((row) => [...row, row[2] ?? ""]);
    assert.deepEqual(
      spilledBeside(`=PANELOLS(${PANEL},TRUE,FALSE,FALSE,"clustered")`, rows),
      spilledBeside(`=PANELOLS(${PANEL},TRUE,FALSE,FALSE,"clustered",E1:E9)`, rows),
    );
  });

  it("counts entities + periods − 1 for both effects as linearmodels does, even where the panel falls apart", () => {
    // Entities a and b are seen only in periods 1–3, c and d only in periods 4–6: two separate panels.
    const rows = ["a", "b", "c", "d"].flatMap((entity, e) =>
      [1, 2, 3].map((step): StoredCellValue[] => [2 * e + step + ((step * e) % 3), step + e / 2 + (e % 2) * step, entity, step + (e < 2 ? 0 : 3)]),
    );
    const table = spilledBeside("=PANELOLS(A1:A12,B1:B12,C1:C12,D1:D12,TRUE,TRUE)", rows);
    assert.deepEqual(table.find((row) => row[0] === "Df Residuals")?.[1], 12 - 1 - (4 + 6 - 1));
  });

  it("reads y and every other range as rows when y is a row, as OLS does", () => {
    const rows = PANEL_ROWS[0]?.map((_, column) => PANEL_ROWS.map((row) => row[column] ?? "")) ?? [];
    const byRows = spilledBeside(`=PANELOLS(A1:I1,A2:I2,A3:I3,A4:I4,TRUE,FALSE,FALSE,"clustered")`, rows);
    assert.ok(byRows.length > 1);
    assert.deepEqual(byRows, spilledBeside(`=PANELOLS(${PANEL},TRUE,FALSE,FALSE,"clustered")`, PANEL_ROWS));
    const ivRows = IV_ROWS[0]?.map((_, column) => IV_ROWS.map((row) => row[column] ?? "")) ?? [];
    assert.deepEqual(
      spilledBeside('=IV2SLS(A1:H1,A2:H2,A3:H3,A4:H5,TRUE,FALSE,"clustered",A6:H6)', ivRows),
      spilledBeside(`=IV2SLS(${IV},TRUE,FALSE,"clustered",F1:F8)`, IV_ROWS),
    );
  });

  it("answers #N/A for the periods when the period column is left out", () => {
    const table = spilledBeside("=PANELOLS(A1:A9,B1:B9,C1:C9)", PANEL_ROWS);
    assert.deepEqual(
      table.find((row) => row[0] === "Time periods"),
      ["Time periods", "#N/A", "", "", "", "", ""],
    );
  });
});

describe("the pure rules", () => {
  it("demeaned subtracts each group's mean", () => {
    assert.deepEqual(demeaned([1, 3, 10, 20], [0, 0, 1, 1], 2), [-1, 1, -5, 5]);
  });

  it("withinTransform takes out entity means, period means or both, with the effects' rank", () => {
    const effects = { entities: [0, 0, 1, 1], entityCount: 2, times: [0, 1, 0, 1], timeCount: 2, entityEffects: true, timeEffects: true };
    const both = withinTransform([[1, 2, 4, 9]], effects);
    assert.equal(both.rank, 3);
    [1, -1, -1, 1].forEach((sign, row) => assert.ok(isClose(both.columns[0]?.[row], sign, 1e-12, 1e-12)));
    assert.deepEqual(withinTransform([[1, 2]], { ...effects, entities: [0, 0], times: null, timeEffects: false }).rank, 2);
    assert.deepEqual(withinTransform([[1, 2]], { ...effects, entityEffects: false, timeEffects: false }), { columns: [[1, 2]], rank: 0 });
  });

  it("isAbsorbed and isNested", () => {
    assert.equal(isAbsorbed([1, 1, 2, 2], [0, 0, 0, 0]), true);
    assert.equal(isAbsorbed([0, 0], [0, 0]), true);
    assert.equal(isAbsorbed([1, 2], [-0.5, 0.5]), false);
    assert.equal(isNested([0, 0, 1, 1], [5, 5, 5, 6]), false);
    assert.equal(isNested([0, 0, 1, 1], [5, 5, 6, 6]), true);
    assert.equal(isNested([], []), true);
  });
});

const baseSeed = Number(process.env["IV_PANEL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 25;
const TOLERANCE = 1e-8;

const coefficientsOf = (table: CellValue[][], count: number): number[] => table.slice(1, count + 1).map((row) => Number(row[1]));
const round = (value: number): number => Math.round(value * 1000) / 1000;

function panelRows(random: Random): { rows: StoredCellValue[][]; size: number } {
  const entities = 3 + Math.floor(random() * 4);
  const periods = 3 + Math.floor(random() * 3);
  const rows = Array.from({ length: entities * periods }, (_, index): StoredCellValue[] => {
    const entity = Math.floor(index / periods);
    const x1 = round(random() * 10 + entity);
    const x2 = round(random() * 5);
    return [round(2 * x1 - x2 + 3 * entity + random()), x1, x2, `e${entity}`, index % periods];
  });
  return { rows, size: rows.length };
}

describe(`generated data (seed ${baseSeed}; rerun with IV_PANEL_SEED=${baseSeed})`, () => {
  it("IV2SLS with the regressors as their own instruments is OLS", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach((_, index) => {
      const { rows, size } = panelRows(random);
      const iv = coefficientsOf(spilledBeside(`=IV2SLS(A1:A${size},B1:B${size},C1:C${size},C1:C${size})`, rows), 3);
      const ols = coefficientsOf(spilledBeside(`=OLS(A1:A${size},B1:C${size})`, rows), 3);
      iv.forEach((value, k) => assert.ok(isClose(value, ols[k] ?? Number.NaN, TOLERANCE, TOLERANCE), `case ${index} ${k}: ${value} vs ${ols[k]}`));
    });
  });

  it("shifting y within an entity, or relabelling the entities, leaves the entity-effects fit unchanged", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach((_, index) => {
      const { rows, size } = panelRows(random);
      const formula = `=PANELOLS(A1:A${size},B1:C${size},D1:D${size},E1:E${size})`;
      const base = spilledBeside(formula, rows);
      const shifted = rows.map((row): StoredCellValue[] => [
        Number(row[0]) + Number(String(row[3]).slice(1)) * 7,
        row[1] ?? 0,
        row[2] ?? 0,
        row[3] ?? "",
        row[4] ?? 0,
      ]);
      const relabelled = rows.map((row) => row.slice(0, 3).concat(`store-${String(row[3])}`, row[4] ?? 0));
      [spilledBeside(formula, shifted), spilledBeside(formula, relabelled)].forEach((table, which) =>
        coefficientsOf(base, 2).forEach((value, k) =>
          assert.ok(isClose(coefficientsOf(table, 2)[k], value, TOLERANCE, TOLERANCE), `case ${index}/${which} ${k}`),
        ),
      );
    });
  });
});

// Past the exact scores' budget, a robust Wald χ² whose F times the count tested passes the largest double (#643).
const OVERFLOW_ROWS = 100;
const OVERFLOW_YS = [2 - 2 ** -52, 1, 2 ** -25.5, 1, 0, 1];
const OVERFLOW_SPLIT = 2 ** -511;

function overflowRows(): StoredCellValue[][] {
  const entry = (i: number, block: number): number => (Math.floor(i / 2) === block ? (i % 2 === 0 ? 1 : OVERFLOW_SPLIT) : 0);
  return Array.from({ length: OVERFLOW_ROWS }, (_, i) => [OVERFLOW_YS[i] ?? 0, entry(i, 0), entry(i, 1), entry(i, 2)]);
}

describe("IV2SLS's robust Wald χ² past the largest double", () => {
  it("is #NUM!, its p with it", () => {
    const rows = spilledBeside(
      `=IV2SLS(A1:A${OVERFLOW_ROWS},B1:C${OVERFLOW_ROWS},D1:D${OVERFLOW_ROWS},D1:D${OVERFLOW_ROWS},FALSE,FALSE,"robust")`,
      overflowRows(),
    );
    const at = (name: string): CellValue | undefined => rows.find((row) => row[0] === name)?.[1];
    assert.equal(at("Wald chi2"), "#NUM!");
    assert.equal(at("Prob (Wald chi2)"), "#NUM!");
  });
});
