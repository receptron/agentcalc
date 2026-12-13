// PADJUST, which Excel and Google Sheets do not have. Checked against statsmodels' multipletests
// (fixtures/padjust-reference.json, from tests/tools/generate_padjust_reference.py), the argument
// rules both ways, and generated p-values against properties each method must hold: no adjusted
// value below its p-value or above 1, the p-values' order kept, and the known orderings between
// methods (Bonferroni ≥ Šidák, Holm ≥ Holm-Šidák, Holm ≥ Hochberg ≥ Hommel, BY ≥ BH ≥ two-stage). Generated cases print their seed; rerun one with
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
  referenceCases("padjust-reference.json", isTableCase).forEach(({ formula, rows, expected }) => {
    it(`${formula} over ${rows.flat().length} cells`, () => {
      const actual = answer(formula, rows);
      const wanted = typeof expected === "string" ? [[expected]] : keptRows(expected);
      assert.equal(actual.length, wanted.length, `${formula}: ${JSON.stringify(actual)}`);
      wanted.forEach((row, r) =>
        row.forEach((cell, c) => assert.ok(sameCell(actual[r]?.[c], cell), `${formula} [${r},${c}]: ${String(actual[r]?.[c])} vs ${String(cell)}`)),
      );
    });
  });
});

const ps = [[0.01], [0.04], [0.03], [0.5]];

describe("PADJUST's arguments", () => {
  it("reads the method in any case, Holm when left out, and #VALUE! for any other", () => {
    assert.deepEqual(answer("=PADJUST(A1:A4)", ps), answer('=PADJUST(A1:A4, "HOLM")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "Fdr_BH")', ps), answer('=PADJUST(A1:A4, "bh")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbky")', ps), [["#VALUE!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "Holm-Sidak")', ps), answer('=PADJUST(A1:A4, "holm-sidak")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "hochberg")', ps), answer('=PADJUST(A1:A4, "simes-hochberg")', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "BY")', ps), answer('=PADJUST(A1:A4, "fdr_by")', ps));
    assert.deepEqual(answer("=PADJUST(A1:A4, 1)", ps), [["#VALUE!"]]);
    assert.deepEqual(answer("=PADJUST(A1:A4, NA())", ps), [["#N/A"]]);
  });

  it("answers R's p.adjust for a known list", () => {
    // R: p.adjust(c(0.01, 0.04, 0.03, 0.5), "holm") and "BH".
    assert.deepEqual(answer("=PADJUST(A1:A4)", ps), [[0.04], [0.09], [0.09], [0.5]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "bh")', ps), [[0.04], [0.05333333333333334], [0.05333333333333334], [0.5]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "bonferroni")', ps), [[0.04], [0.16], [0.12], [1]]);
  });

  it("answers statsmodels for the other methods over a known list", () => {
    // statsmodels 0.15.0: multipletests([0.01, 0.04, 0.03, 0.5], method=...)[1].
    const known: [string, number[]][] = [
      ["sidak", [0.03940399, 0.15065344, 0.11470719, 0.9375]],
      ["holm-sidak", [0.03940399, 0.087327, 0.087327, 0.5]],
      ["simes-hochberg", [0.04, 0.08, 0.08, 0.5]],
      ["hommel", [0.04, 0.08, 0.06, 0.5]],
      ["fdr_by", [0.08333333333333331, 0.1111111111111111, 0.1111111111111111, 1]],
      ["fdr_tsbh", [0.03, 0.04, 0.04, 0.375]],
    ];
    known.forEach(([method, wanted]) =>
      answer(`=PADJUST(A1:A4, "${method}")`, ps).forEach(([cell], index) =>
        assert.ok(sameCell(cell, wanted[index] ?? 0), `${method} [${index}]: ${String(cell)}`),
      ),
    );
  });

  it("reads alpha for the two-stage method only, 0.05 when left out, #NUM! outside (0, 1)", () => {
    // statsmodels: multipletests([0.01, 0.04, 0.03, 0.5], method="fdr_tsbh", alpha=0.2)[1].
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbh", 0.2)', ps), [[0.01], [0.013333333333333334], [0.013333333333333334], [0.125]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbh", )', ps), answer('=PADJUST(A1:A4, "fdr_tsbh", 0.05)', ps));
    assert.deepEqual(answer('=PADJUST(A1:A4, "holm", 0.2)', ps), answer('=PADJUST(A1:A4, "holm")', ps));
    ["0", "1", "-0.1", "2"].forEach((alpha) => assert.deepEqual(answer(`=PADJUST(A1:A4, "fdr_tsbh", ${alpha})`, ps), [["#NUM!"]], alpha));
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbh", "a")', ps), [["#VALUE!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbh", NA())', ps), [["#N/A"]]);
  });
});

describe("PADJUST's arguments", () => {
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
    // statsmodels: multipletests([0.01, 0.01, 0.04], method="holm", "fdr_bh" and "hommel")[1], in its arithmetic.
    const tied = [[0.01], [0.01], [0.04]];
    assert.deepEqual(answer("=PADJUST(A1:A3)", tied), [[0.03], [0.03], [0.04]]);
    assert.deepEqual(answer('=PADJUST(A1:A3, "hommel")', tied), [[0.02], [0.02], [0.04]]);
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
});

describe("PADJUST's arguments", () => {
  it("is refused with no argument or a fourth", () => {
    assert.deepEqual(answer("=PADJUST()", [[""]]), [["#ERROR!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A2, "bh", 0.05, 1)', [[0.1], [0.2]]), [["#ERROR!"]]);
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

const METHODS: AdjustMethod[] = ["bonferroni", "sidak", "holm", "holm-sidak", "simes-hochberg", "hommel", "bh", "by", "tsbh"];
const SMALL_ALPHA = 0.01;
const ALPHAS = [SMALL_ALPHA, 0.05, 0.25];
/** A margin so that a Benjamini-Hochberg value at alpha itself, rounded either way, is not read as clear of it. */
const CLEAR_OF_ALPHA = 1 + 1e-9;

/** Pairs [larger, smaller] where the first method's adjusted value is never below the second's. */
const DOMINATES: [AdjustMethod, AdjustMethod][] = [
  ["bonferroni", "holm"],
  ["bonferroni", "sidak"],
  ["sidak", "holm-sidak"],
  ["holm", "holm-sidak"],
  ["holm", "simes-hochberg"],
  ["simes-hochberg", "hommel"],
  ["holm", "bh"],
  ["by", "bh"],
  ["bh", "tsbh"],
];

const atLeast = (larger: number, smaller: number): boolean => larger >= smaller * (1 - RELATIVE_TOLERANCE);

/** Whether a's order is b's: a[i] < a[j] only where b[i] ≤ b[j]. */
const keepsOrder = (adjusted: readonly number[], ps: readonly number[]): boolean =>
  ps.every((p, i) => ps.every((q, j) => !(p < q) || (adjusted[i] ?? 0) <= (adjusted[j] ?? 0)));

describe(`PADJUST over generated p-values (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const lists = Array.from({ length: GENERATED }, () => generatedPValues(random));

  it("adjusts each p-value up (but the two-stage method, which may lower it), to at most 1, and keeps their order", () => {
    lists.forEach((ps) =>
      METHODS.forEach((method) => {
        const adjusted = adjustedPValues(ps, method);
        const raised = (value: number, index: number): boolean => method === "tsbh" || atLeast(value, ps[index] ?? 0);
        assert.ok(
          adjusted.every((value, index) => raised(value, index) && value >= 0 && value <= 1),
          `${method} ${JSON.stringify(ps)}`,
        );
        assert.ok(keepsOrder(adjusted, ps), `${method} ${JSON.stringify(ps)}`);
      }),
    );
  });

  it("keeps the known orderings between methods, and gives one p-value its own adjustment", () => {
    lists.forEach((ps) => {
      const alpha = ALPHAS[Math.floor(random() * ALPHAS.length)] ?? 0.05;
      DOMINATES.forEach(([larger, smaller]) => {
        const [high, low] = [adjustedPValues(ps, larger, alpha), adjustedPValues(ps, smaller, alpha)];
        ps.forEach((_, index) => assert.ok(atLeast(high[index] ?? 0, low[index] ?? 0), `${larger} ≥ ${smaller} at ${alpha}: ${JSON.stringify(ps)}`));
      });
      // Šidák's 1 − (1 − p)¹ is p only to rounding, in statsmodels' arithmetic as here.
      METHODS.forEach((method) => assert.ok(sameCell(adjustedPValues(ps.slice(0, 1), method)[0], ps[0] ?? 0), `${method} ${String(ps[0])}`));
    });
  });

  it("gives the two-stage method Benjamini-Hochberg's answer when its first stage rejects none or all", () => {
    lists.forEach((ps) => {
      const bh = adjustedPValues(ps, "bh");
      const none = bh.every((value) => value > SMALL_ALPHA * CLEAR_OF_ALPHA);
      if (none) assert.deepEqual(adjustedPValues(ps, "tsbh", SMALL_ALPHA), bh, JSON.stringify(ps));
    });
    assert.deepEqual(adjustedPValues([0.001, 0.002], "tsbh"), adjustedPValues([0.001, 0.002], "bh"));
  });

  it("names its methods and nothing else", () => {
    assert.deepEqual(
      ["holm", "BONFERRONI", "Bh", "fdr_bh", "fdr_by", "By", "Sidak", "holm-sidak", "Hochberg", "simes-hochberg", "HOMMEL", "fdr_tsbh"].map(adjustMethod),
      ["holm", "bonferroni", "bh", "bh", "by", "by", "sidak", "holm-sidak", "simes-hochberg", "simes-hochberg", "hommel", "tsbh"],
    );
    assert.deepEqual(["hs", "h", "fdr_tsbky", "fdr_gbs", "tsbh", "constructor", ""].map(adjustMethod), [null, null, null, null, null, null, null]);
  });
});
