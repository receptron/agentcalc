// ETS.AUTO: the models it tries, its choice, its parts and its refusals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const SEASON = 4;
const POINTS = 20;
const positive: number[] = Array.from({ length: POINTS }, (_, t) => 30 + t + 6 * Math.sin((Math.PI * t) / 2) + ((t * 7) % 5) / 2);
const shifted = positive.map((value) => value - 40);

const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const auto = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=ETS.AUTO(A1:A${values.length}${rest})`, column(values));
const codes = (values: readonly number[], rest: string): string[] =>
  auto(values, rest)
    .slice(1)
    .map((row) => String(row[0]));

describe("ETS.AUTO's models", () => {
  it("tries AutoETS's models: without a period no season, with one every season", () => {
    assert.deepEqual(codes(positive, ',,,,"models"').toSorted(), ["AAN", "AAdN", "ANN", "MAN", "MAdN", "MNN"]);
    const seasonal = codes(positive, `,${SEASON},,,"models"`);
    assert.equal(seasonal.length, 15);
    assert.ok(!seasonal.some((code) => code.startsWith("A") && code.endsWith("M")), "no additive error with a multiplicative season");
  });

  it("leaves out multiplicative parts over values at or below 0, and seasons with fewer than two of them", () => {
    assert.ok(codes(shifted, `,${SEASON},,,"models"`).every((code) => !code.includes("M")));
    assert.ok(codes(positive.slice(0, 2 * SEASON - 1), `,${SEASON},,,"models"`).every((code) => code.endsWith("N")));
  });

  it("ranks by the criterion, least first", () => {
    ["aicc", "aic", "bic"].forEach((criterion) => {
      const table = auto(positive, `,${SEASON},,"${criterion}","models"`);
      const at = table[0]?.findIndex((name) => String(name).toLowerCase() === criterion) ?? -1;
      const column = table.slice(1).map((row) => Number(row[at]));
      assert.deepEqual(
        column,
        column.toSorted((a, b) => a - b),
        criterion,
      );
    });
  });
});

describe("ETS.AUTO's answer", () => {
  it("answers the chosen model's summary and forecast as ETS does", () => {
    const summary = auto(positive, `,${SEASON},,,"summary"`);
    const [label, code] = summary[0] ?? [];
    assert.equal(label, "model");
    const ets = (rest: string): CellValue[][] => spilledBeside(`=ETS(A1:A${POINTS},"${String(code)}",${SEASON}${rest})`, column(positive));
    assert.deepEqual(summary.slice(1), ets(',,"summary"'));
    assert.deepEqual(auto(positive, `,${SEASON},3`), ets(",3"));
  });

  it("refuses a period that is not a whole number from 1, an unknown criterion or part, and a missing point", () => {
    ["0", "1.5", "-4"].forEach((period) => assert.deepEqual(auto(positive, `,${period}`), [["#NUM!"]], period));
    assert.deepEqual(auto(positive, ',,,"hqic"'), [["#VALUE!"]]);
    assert.deepEqual(auto(positive, ',,,,"table"'), [["#VALUE!"]]);
    assert.deepEqual(auto([1, "", 3, 4]), [["#VALUE!"]]);
  });

  it("is #NUM! when no model fits so few points", () => {
    assert.deepEqual(auto([5]), [["#NUM!"]]);
  });
});
