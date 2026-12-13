// TOST against statsmodels' ttost_ind and ttost_paired (the fixture written by
// tests/tools/generate_tost_reference.py), the argument rules, and properties over generated samples.
// Generated cases print their seed; rerun one with TOST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { valuesOf } from "./formulaColumns.ts";
import { expectReferenceTables, isClose, referenceTables } from "./scipyReference.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const FIXTURE = "tost-reference.json";

describe("against statsmodels' ttost_ind and ttost_paired", () => {
  it("spills every table of the fixture within 1e-9", () => {
    expectReferenceTables(FIXTURE);
  });

  it("answers each table's p value without the detail", () => {
    referenceTables(FIXTURE).forEach(({ formula, columns, values }) => {
      const [plain] = valuesOf([formula.replace(",TRUE)", ")")], columns);
      assert.ok(isClose(plain, Number(values[0]?.[1])), `${formula}: ${String(plain)}`);
    });
  });

  it("covers every type", () => {
    const formulas = referenceTables(FIXTURE).map(({ formula }) => formula);
    [",1,TRUE)", ",2,TRUE)", ",3,TRUE)"].forEach((part) =>
      assert.ok(
        formulas.some((formula) => formula.includes(part)),
        part,
      ),
    );
  });
});

const X = [1.1, 2.3, 3.2, 4.8, 5.5, 6.1, 7.4, 8.9];
const Y = [2.5, 3.7, 4.1, 6.6, 7.2, 8.8, 9.5, 10.4];
const answer = (formula: string, columns: (number | string)[][] = [X, Y]): CellValue | undefined => valuesOf([formula], columns)[0];

describe("the arguments", () => {
  it("default to the pooled test, and spill the labels in order", () => {
    assert.equal(answer("=TOST(A1:A8,B1:B8,-1,1)"), answer("=TOST(A1:A8,B1:B8,-1,1,2)"));
    assert.deepEqual(
      spilledBeside(
        "=TOST(A1:A8,B1:B8,-1,1,,TRUE)",
        X.map((x, row) => [x, Y[row] ?? 0]),
      ).map(([label]) => label),
      ["pvalue", "statistic_low", "pvalue_low", "statistic_upp", "pvalue_upp", "df"],
    );
  });

  it("nest the detail in INDEX", () => {
    assert.equal(answer("=INDEX(TOST(A1:A8,B1:B8,-1,1,1,TRUE),6,2)"), 7);
  });

  const cases: [string, string, (number | string)[][]?][] = [
    ["=TOST(A1:A8,B1:B8,-1,1,4)", "#NUM!"],
    ["=TOST(A1:A8,B1:B8,-1,1,0)", "#NUM!"],
    ['=TOST(A1:A8,B1:B8,"x",1)', "#VALUE!"],
    ['=TOST(A1:A8,B1:B8,-1,1,2,"maybe")', "#VALUE!"],
    ["=TOST(A1:A8,B1:B7,-1,1,1)", "#N/A"],
    ["=TOST(A1:A1,B1:B1,-1,1)", "#DIV/0!"],
    [
      "=TOST(A1:A3,B1:B3,-1,1)",
      "#DIV/0!",
      [
        [2, 2, 2],
        [3, 3, 3],
      ],
    ],
    [
      "=TOST(A1:A3,B1:B3,-1,1)",
      "#N/A",
      [
        [2, "=NA()", 4],
        [3, 4, 5],
      ],
    ],
  ];
  cases.forEach(([formula, expected, columns]) => {
    it(`${formula} is ${expected}`, () => {
      assert.equal(answer(formula, columns), expected);
    });
  });
});

const baseSeed = Number(process.env["TOST_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const sampleOf = (random: Random, size: number): number[] => Array.from({ length: size }, () => Math.round(random() * 2000) / 100);
const sizeOf = (random: Random): number => 3 + Math.floor(random() * 20);

describe(`generated samples (seed ${baseSeed}; rerun with TOST_SEED=${baseSeed})`, () => {
  it("give the larger one-sided p, each the matching one-sided T.TEST shifted by its bound", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const size = sizeOf(random);
      const [first, second] = [sampleOf(random, size), sampleOf(random, size)];
      const [low, upp] = [-random() * 3, random() * 3];
      const lowered = first.map((value) => value - low);
      const raised = first.map((value) => value - upp);
      [1, 2, 3].forEach((type) => {
        const span = `A1:A${size},B1:B${size}`;
        const [tost, atLow, atUpp] = valuesOf(
          [`=TOST(${span},${low},${upp},${type})`, `=T.TEST(C1:C${size},B1:B${size},"greater",${type})`, `=T.TEST(D1:D${size},B1:B${size},"less",${type})`],
          [first, second, lowered, raised],
        );
        assert.ok(typeof atLow === "number" && typeof atUpp === "number", `type ${type}`);
        assert.ok(isClose(tost, Math.max(atLow, atUpp), 1e-9), `type ${type}: ${String(tost)} vs ${atLow}, ${atUpp}`);
      });
    });
  });
});
