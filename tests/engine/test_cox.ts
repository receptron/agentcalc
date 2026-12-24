// COXPH and COXPH.PREDICT, which Excel and Google Sheets do not have, against statsmodels' PHReg
// (fixtures/cox-reference.json, from tests/tools/generate_cox_reference.py): Breslow and Efron ties,
// strata, hazard ratios and survival from statsmodels' baseline cumulative hazard. statsmodels fits by
// Newton's method as here, so they agree to rounding. Then the argument rules both ways, and generated
// properties, which print their seed; rerun them with COX_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom } from "./seededRandom.ts";
import { coxSubjects, subjectsAtRisk } from "../../src/engine/functions/cox-subjects.ts";
import { survivalCurves, type CoxSubject } from "../../src/engine/functions/cox-math.ts";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { near, numberAt } from "./tableNumbers.ts";

// The same Newton iteration in another order of floating-point operations.
const SAME_ITERATION = 1e-9;
const HEADER = ["coef", "exp(coef)", "std err", "z", "P>|z|", "[0.025", "0.975]"];

interface CoxCase {
  durations: number[];
  events: number[];
  xs: number[][];
  ties: string;
  strata: string[] | null;
  params: number[];
  bse: number[];
  llf: number;
  llnull: number;
  events_count: number;
  points?: number[][];
  hazard_ratio?: number[];
  times?: number[];
  survival?: number[][];
}

const isCoxCase = (value: unknown): value is CoxCase =>
  isObject(value) &&
  isNumbers(field(value, "durations")) &&
  isNumbers(field(value, "events")) &&
  isMatrix(field(value, "xs")) &&
  typeof field(value, "ties") === "string" &&
  isNumbers(field(value, "params")) &&
  isNumbers(field(value, "bse"));

const cases = referenceCases("cox-reference.json", isCoxCase);

const LETTER_A = 65;
const columnLetter = (index: number): string => String.fromCodePoint(LETTER_A + index);

/** Durations in A, events in B, covariates from C, strata after them. */
function sheetOf(reference: Pick<CoxCase, "durations" | "events" | "xs" | "strata">): { rows: StoredCellValue[][]; args: string } {
  const n = reference.durations.length;
  const k = reference.xs[0]?.length ?? 0;
  const rows = reference.durations.map((duration, r): StoredCellValue[] => [
    duration,
    reference.events[r] ?? 0,
    ...(reference.xs[r] ?? []),
    ...(reference.strata ? [reference.strata[r] ?? ""] : []),
  ]);
  return { rows, args: `A1:A${n}, B1:B${n}, C1:${columnLetter(k + 1)}${n}` };
}

const strataRange = (reference: CoxCase): string => {
  const n = reference.durations.length;
  const column = columnLetter((reference.xs[0]?.length ?? 0) + 2);
  return reference.strata ? `, ${column}1:${column}${n}` : "";
};

describe("COXPH against statsmodels' PHReg", () => {
  cases.forEach((reference, index) => {
    it(`case ${index}: ${reference.ties}${reference.strata ? ", strata" : ""}, ${reference.durations.length} rows`, () => {
      const { rows, args } = sheetOf(reference);
      const table = spilledBeside(`=COXPH(${args}, "${reference.ties}", FALSE${strataRange(reference)})`, rows);
      assert.deepEqual(table[0], ["", ...HEADER]);
      reference.params.forEach((value, j) => {
        near(numberAt(table, j + 1, 1), value, SAME_ITERATION, `coef ${j}`);
        near(numberAt(table, j + 1, 2), Math.exp(value), SAME_ITERATION, `ratio ${j}`);
        near(numberAt(table, j + 1, 3), reference.bse[j] ?? Number.NaN, SAME_ITERATION, `bse ${j}`);
      });
      const k = reference.params.length;
      const labels: [string, number][] = [
        ["Log partial likelihood", reference.llf],
        ["LL-Null", reference.llnull],
        ["LR chi2", 2 * (reference.llf - reference.llnull)],
      ];
      labels.forEach(([label, value], offset) => {
        assert.equal(table[k + 1 + offset]?.[0], label);
        near(numberAt(table, k + 1 + offset, 1), value, SAME_ITERATION, label);
      });
      assert.deepEqual(
        table.slice(k + 5).map((row) => row.slice(0, 2)),
        [
          ["No. Observations", reference.durations.length],
          ["No. Events", reference.events_count],
        ],
      );
    });
  });
});

describe("COXPH.PREDICT against statsmodels' predict and baseline_cumulative_hazard", () => {
  cases.forEach((reference, index) => {
    const { points, hazard_ratio: ratios, times, survival } = reference;
    if (!points || !ratios || !times || !survival) return;
    const { rows, args } = sheetOf(reference);
    const literal = `{${points.map((point) => point.join(",")).join(";")}}`;
    it(`case ${index}: hazard ratios at ${points.length} points`, () => {
      const table = spilledBeside(`=COXPH.PREDICT(${args}, ${literal})`, rows);
      ratios.forEach((value, m) => near(numberAt(table, m, 0), value, SAME_ITERATION, `ratio ${m}`));
    });
    it(`case ${index}: survival at each event time`, () => {
      const table = spilledBeside(`=COXPH.PREDICT(${args}, ${literal}, "survival")`, rows);
      assert.deepEqual(table[0], ["time", ...points.map((_, m) => m + 1)]);
      times.forEach((time, t) => {
        near(numberAt(table, t + 1, 0), time, SAME_ITERATION, `time ${t}`);
        survival.forEach((curve, m) => near(numberAt(table, t + 1, m + 1), curve[t] ?? Number.NaN, SAME_ITERATION, `survival ${t},${m}`));
      });
    });
  });
});

/** A small cohort with overlap between the covariate and the event times. */
const SMALL = {
  durations: [5, 8, 3, 12, 7, 9, 4, 15, 6, 10, 2, 11],
  events: [1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1],
  xs: [[1.2], [0.4], [1.9], [0.1], [1.5], [0.7], [0.2], [-0.3], [1.1], [0.5], [2.2], [0.9]],
  strata: null,
};

const firstCell = (formula: string, rows: StoredCellValue[][]): string => String(spilledBeside(formula, rows)[0]?.[0] ?? "");

describe("the argument rules", () => {
  const { rows, args } = sheetOf(SMALL);

  it("names the covariates and the durations from a header row", () => {
    const table = spilledBeside(`=COXPH(A1:A13, B1:B13, C1:C13, , TRUE)`, [["months", "churned", "price"], ...rows]);
    assert.deepEqual(
      table.slice(0, 2).map((row) => row[0]),
      ["months", "price"],
    );
    assert.equal(numberAt(table, 1, 1), numberAt(spilledBeside(`=COXPH(${args})`, rows), 1, 1));
  });

  it("leaves out a subject with a blank cell", () => {
    const whole = spilledBeside(`=COXPH(${args})`, rows);
    const gapped = spilledBeside(`=COXPH(A1:A14, B1:B14, C1:C14)`, [...rows.slice(0, 3), [4, "", 1], ...rows.slice(3)]);
    assert.deepEqual(gapped, whole);
  });

  it("takes ties without regard to case; Efron differs from Breslow only with tied event times", () => {
    assert.deepEqual(spilledBeside(`=COXPH(${args}, "EFRON")`, rows), spilledBeside(`=COXPH(${args}, "efron")`, rows));
    near(numberAt(spilledBeside(`=COXPH(${args}, "efron")`, rows), 1, 1), numberAt(spilledBeside(`=COXPH(${args})`, rows), 1, 1), SAME_ITERATION, "no ties");
  });

  it("answers the errors of its arguments", () => {
    const expectations: [string, StoredCellValue[][], string][] = [
      [`=COXPH(${args}, "exact")`, rows, "#VALUE!"],
      [`=COXPH.PREDICT(${args}, {1}, "median")`, rows, "#VALUE!"],
      [`=COXPH(${args})`, [[-1, 1, 0.5], ...rows.slice(1)], "#NUM!"],
      [`=COXPH(${args})`, [[5, 2, 0.5], ...rows.slice(1)], "#VALUE!"],
      [`=COXPH(${args})`, [[5, 1, "high"], ...rows.slice(1)], "#VALUE!"],
      [`=COXPH(${args})`, [[5, 1, "=NA()"], ...rows.slice(1)], "#N/A"],
      [`=COXPH(A1:A12, B1:B11, C1:C12)`, rows, "#N/A"],
      [`=COXPH(A1:A12, B1:B12, C1:C11)`, rows, "#N/A"],
      [`=COXPH.PREDICT(${args}, {1,2})`, rows, "#REF!"],
      [`=COXPH(${args}, "exact")`, [[5, 1, "=NA()"], ...rows.slice(1)], "#N/A"],
      [`=COXPH.PREDICT(${args}, {1}, "median")`, [[5, 1, "=NA()"], ...rows.slice(1)], "#N/A"],
    ];
    expectations.forEach(([formula, data, expected]) => assert.equal(firstCell(formula, data), expected, formula));
  });

  it("answers #DIV/0! with no events and #NUM! when a covariate orders the events", () => {
    assert.equal(
      firstCell(
        `=COXPH(${args})`,
        rows.map((row) => [row[0] ?? 0, 0, row[2] ?? 0]),
      ),
      "#DIV/0!",
    );
    const ordered = rows.map((row) => [row[0] ?? 0, 1, -Number(row[0])]);
    assert.equal(firstCell(`=COXPH(${args})`, ordered), "#NUM!");
  });

  it("predicts the same survival when covariates and points move together, however far e^(x·β) would overflow", () => {
    const OFFSET = 2000;
    const moved = rows.map((row) => [row[0] ?? 0, row[1] ?? 0, Number(row[2]) + OFFSET]);
    const atZero = spilledBeside(`=COXPH.PREDICT(${args}, {0.5;1.5}, "survival")`, rows);
    const far = spilledBeside(`=COXPH.PREDICT(${args}, {${0.5 + OFFSET};${1.5 + OFFSET}}, "survival")`, moved);
    assert.equal(far.length, atZero.length);
    atZero.slice(1).forEach((row, t) => row.forEach((cell, col) => near(numberAt(far, t + 1, col), Number(cell), SAME_ITERATION * 10, `${t},${col}`)));
  });

  it("predicts survival that starts at 1 and falls, lower for a larger hazard ratio", () => {
    const table = spilledBeside(`=COXPH.PREDICT(${args}, {0;2}, "survival")`, rows);
    assert.equal(numberAt(table, 1, 1), 1);
    const curves = [1, 2].map((col) =>
      table
        .slice(1)
        .map((row) => row[col])
        .filter((cell): cell is number => typeof cell === "number"),
    );
    curves.forEach((curve) => curve.forEach((value, t) => assert.ok(t === 0 || value <= (curve[t - 1] ?? 1))));
    const ratio = numberAt(spilledBeside(`=COXPH(${args})`, rows), 1, 2);
    (curves[0] ?? []).forEach((value, t) => assert.ok(ratio > 1 ? (curves[1]?.[t] ?? 0) <= value : (curves[1]?.[t] ?? 0) >= value, `time ${t}`));
  });
});

describe("cox-math survivalCurves", () => {
  it("keeps the risk set when the subject with the highest x·β has left it", () => {
    const fit = { coefficients: [1000], covariance: [[1]], logLikelihood: 0, nullLogLikelihood: 0 };
    const subjects = [
      { duration: 1, event: false, stratum: 0, x: [1] },
      { duration: 2, event: true, stratum: 0, x: [0] },
      { duration: 3, event: true, stratum: 0, x: [0] },
    ];
    const { times, rows } = survivalCurves(fit, subjects, [[0]], [0]);
    assert.deepEqual(times, [2, 3]);
    assert.equal(rows[0]?.[0], 1);
    near(rows[1]?.[0] ?? Number.NaN, Math.exp(-0.5), SAME_ITERATION, "second time");
  });
});

describe("cox-subjects", () => {
  it("reads subjects, strata numbered by first appearance, blank rows left out", () => {
    assert.deepEqual(coxSubjects([3, 1, ""], [1, true, 0], [[0.5], [2], [1]], ["b", "a", "a"]), [
      { duration: 3, event: true, stratum: 0, x: [0.5] },
      { duration: 1, event: true, stratum: 1, x: [2] },
    ]);
    assert.deepEqual(coxSubjects([], [], [], null), []);
  });

  it("refuses what KAPLANMEIER refuses, and covariates that are not numbers", () => {
    assert.deepEqual(coxSubjects([-1], [1], [[0]], null), NUM_ERROR);
    assert.deepEqual(coxSubjects([1], [2], [[0]], null), VALUE_ERROR);
    assert.deepEqual(coxSubjects([1], [1], [[true]], null), VALUE_ERROR);
    assert.deepEqual(coxSubjects([1, 2], [1], [[0], [1]], null), NA_ERROR);
    assert.deepEqual(coxSubjects([1], [1], [[0], [1]], null), NA_ERROR);
    assert.deepEqual(coxSubjects([1, 2], [1, 0], [[1], [2, 3]], null), NA_ERROR);
    assert.deepEqual(coxSubjects([1], [1], [[NA_ERROR]], null), NA_ERROR);
    assert.deepEqual(coxSubjects([1], [1], [[VALUE_ERROR]], [NA_ERROR]), VALUE_ERROR);
  });
});

const baseSeed = Number(process.env["COX_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 10;

describe(`generated data (COX_SEED=${baseSeed})`, () => {
  it("shifting a covariate leaves the fit unchanged, and scaling it scales its coefficient inversely", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const n = 20 + Math.floor(random() * 40);
      const xs = Array.from({ length: n }, () => [Math.round((random() * 4 - 2) * 100) / 100]);
      const durations = xs.map(([x = 0]) => Math.round((-Math.log(random()) / Math.exp(0.5 * x)) * 10) / 10 + 0.1);
      const events = durations.map(() => (random() < 0.8 ? 1 : 0));
      events[0] = 1;
      const fitted = (transform: (x: number) => number): CellValue[][] => {
        const { rows, args } = sheetOf({ durations, events, xs: xs.map(([x = 0]) => [transform(x)]), strata: null });
        return spilledBeside(`=COXPH(${args}, "efron")`, rows);
      };
      const [base, shifted, scaled] = [fitted((x) => x), fitted((x) => x + 3), fitted((x) => 2 * x)];
      near(numberAt(shifted, 1, 1), numberAt(base, 1, 1), SAME_ITERATION * 10, `trial ${trial} shift`);
      near(numberAt(scaled, 1, 1), numberAt(base, 1, 1) / 2, SAME_ITERATION * 10, `trial ${trial} scale`);
      near(numberAt(shifted, 2, 1), numberAt(base, 2, 1), SAME_ITERATION * 10, `trial ${trial} log-likelihood`);
    });
  });
});

describe("subjectsAtRisk", () => {
  const subject = (duration: number, event: boolean, stratum: number): CoxSubject => ({ duration, event, stratum, x: [duration] });

  it("keeps subjects at or after their own stratum's first event", () => {
    const subjects = [subject(0, false, 0), subject(1, false, 0), subject(1, true, 0), subject(3, false, 0), subject(1, false, 1), subject(2, true, 1)];
    assert.deepEqual(
      subjectsAtRisk(subjects).map((kept) => [kept.duration, kept.stratum]),
      [
        [1, 0],
        [1, 0],
        [3, 0],
        [2, 1],
      ],
    );
  });

  it("keeps no subject of a stratum without an event, and none of no subjects", () => {
    assert.deepEqual(subjectsAtRisk([subject(5, false, 2)]), []);
    assert.deepEqual(subjectsAtRisk([]), []);
  });
});
