// PADJUST, which Excel and Google Sheets do not have. Checked against statsmodels' multipletests
// (fixtures/padjust-reference.json, from tests/tools/generate_padjust_reference.py), the argument
// rules both ways, and generated p-values against properties each method must hold: no adjusted
// value below its p-value or above 1, Holm and Benjamini-Hochberg in the p-values' order, and
// Bonferroni ≥ Holm ≥ Benjamini-Hochberg. Generated cases print their seed; rerun one with
// PADJUST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { adjustedPValues, adjustMethod, type AdjustMethod } from "../../src/engine/functions/padjust-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { asWritten, isTableCase, type ReferenceCell } from "./referenceTableCase.ts";

const RELATIVE_TOLERANCE = 1e-12;

const answer = (formula: string, rows: StoredCellValue[][]): CellValue[][] => asWritten(spilledBeside(formula, rows));

const sameCell = (actual: CellValue | undefined, expected: ReferenceCell): boolean =>
  typeof expected === "number" && typeof actual === "number" ? Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) : actual === expected;

/** The rows `spilledBeside` keeps: those with a cell that is not blank. */
const keptRows = (rows: ReferenceCell[][]): ReferenceCell[][] => rows.filter((row) => row.some((cell) => cell !== ""));

describe("PADJUST against statsmodels' multipletests", () => {
  referenceCases("padjust-reference.json", isTableCase).forEach(({ formula, rows, expected }) =>
    it(`${formula} over ${rows.flat().length} cells`, () => {
      const actual = answer(formula, rows);
      const wanted = typeof expected === "string" ? [[expected]] : keptRows(expected);
      assert.equal(actual.length, wanted.length, `${formula}: ${JSON.stringify(actual)}`);
      wanted.forEach((row, r) =>
        row.forEach((cell, c) => assert.ok(sameCell(actual[r]?.[c], cell), `${formula} [${r},${c}]: ${String(actual[r]?.[c])} vs ${String(cell)}`)),
      );
    }),
  );
});

describe("PADJUST's arguments", () => {
  const ps = [[0.01], [0.04], [0.03], [0.5]];

  it("reads the method in any case, Holm when left out, and #VALUE! for any other", () => {
    assert.deepEqual(answer("=PADJUST(A1:A4)", ps), answer('=PADJUST(A1:A4, "HOLM")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "Fdr_BH")', ps), answer('=PADJUST(A1:A4, "bh")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "sidak")', ps), [["#VALUE!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A4, 1)", ps), [["#VALUE!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A4, NA())", ps), [["#N/A"]]);
  });

  it("answers R's p.adjust for a known list", () => {
    // R: p.adjust(c(0.01, 0.04, 0.03, 0.5), "holm") and "BH".
    assert.deepEqual(answer("=PADJUST(A1:A4)", ps), [[0.04], [0.09], [0.09], [0.5]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "bh")', ps), [[0.04], [0.05333333333333334], [0.05333333333333334], [0.5]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "bonferroni")', ps), [[0.04], [0.16], [0.12], [1]]);
  });

  it("is #NUM! for a p-value outside [0, 1], #VALUE! for text or a logical, and an error for an error", () => {
    assert.deepEqual(answer("=PADJUST(A1:A2)", [[0.2], [1.5]]), [["#NUM!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A2)", [[0.2], [-0.1]]), [["#NUM!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A2)", [[0.2], ["p"]]), [["#VALUE!"]]);
    assert.deepEqual(answer("=PADJUST({0.2,TRUE})", [[""]]), [["#VALUE!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A2)", [[0.2], ["=1/0"]]), [["#DIV/0!"]]);
  });

  it("leaves a blank cell blank and uncounted, and is #CALC! with no p-value", () => {
    assert.deepEqual(answer('=PADJUST(A1:C1, "bonferroni")', [[0.1, "", 0.2]]), [[0.2, "", 0.4]]);
    assert.deepEqual(answer("=PADJUST(A1:A2)", [[""], [""]]), [["#CALC!"]]);
  });

  it("takes an array or one value", () => {
    assert.deepEqual(answer('=PADJUST({0.01,0.02}, "bonferroni")', [[""]]), [[0.02, 0.04]]);
    assert.deepEqual(answer("=PADJUST(0.3)", [[""]]), [[0.3]]);
  });

  it("reads an array as the sheet shows it: an omitted element is 0, an empty text is no test", () => {
    // HSTACK(,0.2) spills 0 and 0.2, and COUNT counts both, as in Excel.
    assert.deepEqual(answer('=PADJUST(HSTACK(,0.2), "bonferroni")', [[""]]), [[0, 0.4]]);
    assert.deepEqual(answer('=PADJUST(IF(A1:B1="","",A1:B1), "bonferroni")', [["", 0.2]]), [["", 0.2]]);
  });

  it("gives tied p-values one adjusted value", () => {
    // statsmodels: multipletests([0.01, 0.01, 0.04], method="holm" and "fdr_bh")[1], in its arithmetic.
    const tied = [[0.01], [0.01], [0.04]];
    assert.deepEqual(answer("=PADJUST(A1:A3)", tied), [[0.03], [0.03], [0.04]]);
    assert.deepEqual(answer('=PADJUST(A1:A3, "bh")', tied), [[0.015000000000000001], [0.015000000000000001], [0.04]]);
  });

  it("counts every p-value of a block as one family, laid out as the block", () => {
    assert.deepEqual(
      answer("=PADJUST(A1:B2)", [
        [0.01, ""],
        [0.02, 0.5],
      ]),
      [
        [0.03, ""],
        [0.04, 0.5],
      ],
    );
  });

  it("is refused with no argument or a third", () => {
    assert.deepEqual(answer("=PADJUST()", [[""]]), [["#ERROR!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A2, "bh", 1)', [[0.1], [0.2]]), [["#ERROR!"]]);
  });
});

const SEED = Number(process.env["PADJUST_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 400;
const LONGEST = 40;
const TIE_SHARE = 0.2;
const DECADES = 12;

const generatedPValues = (random: Random): number[] =>
  Array.from({ length: 1 + Math.floor(random() * LONGEST) }).reduce<number[]>((ps) => {
    const tie = ps.length > 0 && random() < TIE_SHARE;
    return [...ps, tie ? (ps[Math.floor(random() * ps.length)] ?? 0) : random() ** (random() * DECADES)];
  }, []);

const METHODS: AdjustMethod[] = ["bonferroni", "holm", "bh"];

/** Whether a's order is b's: a[i] < a[j] only where b[i] ≤ b[j]. */
const keepsOrder = (adjusted: readonly number[], ps: readonly number[]): boolean =>
  ps.every((p, i) => ps.every((q, j) => !(p < q) || (adjusted[i] ?? 0) <= (adjusted[j] ?? 0)));

describe(`PADJUST over generated p-values (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const lists = Array.from({ length: GENERATED }, () => generatedPValues(random));

  it("adjusts each p-value up, to at most 1, and keeps their order", () => {
    lists.forEach((ps) =>
      METHODS.forEach((method) => {
        const adjusted = adjustedPValues(ps, method);
        assert.ok(
          adjusted.every((value, index) => value >= (ps[index] ?? 0) && value <= 1),
          `${method} ${JSON.stringify(ps)}`,
        );
        assert.ok(keepsOrder(adjusted, ps), `${method} ${JSON.stringify(ps)}`);
      }),
    );
  });

  it("gives Bonferroni ≥ Holm ≥ Benjamini-Hochberg, and one p-value its own adjustment", () => {
    lists.forEach((ps) => {
      const [bonferroni, holm, bh] = METHODS.map((method) => adjustedPValues(ps, method));
      ps.forEach((_, index) => {
        assert.ok((bonferroni?.[index] ?? 0) >= (holm?.[index] ?? 0), JSON.stringify(ps));
        assert.ok((holm?.[index] ?? 0) >= (bh?.[index] ?? 0) * (1 - RELATIVE_TOLERANCE), JSON.stringify(ps));
      });
      METHODS.forEach((method) => assert.deepEqual(adjustedPValues(ps.slice(0, 1), method), ps.slice(0, 1)));
    });
  });

  it("names its methods and nothing else", () => {
    assert.deepEqual(["holm", "BONFERRONI", "Bh", "fdr_bh", "fdr_by", "hs", "constructor", ""].map(adjustMethod), [
      "holm",
      "bonferroni",
      "bh",
      "bh",
      null,
      null,
      null,
      null,
    ]);
  });
});
