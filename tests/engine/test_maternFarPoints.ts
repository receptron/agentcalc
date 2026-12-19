/**
 * Matérn ν 1.5 and 2.5 between points so far apart that exp(−k) is 0: the correlation is its limit 0, as the RBF's
 * is there, where the polynomial times 0 used to be NaN (an infinite distance, or k² past the largest double for
 * ν 2.5) and GPR answered #NUM!.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correlations, type KernelSettings } from "../../src/engine/functions/gp-kernel-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const answers = (formula: string): string => JSON.stringify(spilledBeside(formula, [[""]]));

/** GPR's parameters and log marginal likelihood for two points `far` apart: `kernel` with length_scale and amplitude
 *  held at 1 (`held`) or fitted, then `shape` (Matérn's ν; none for the RBF). */
const parameters = (far: string, kernel: string, shape: string, held: boolean): string =>
  answers(`=GPR({0;${far}}, {0;1}, {0}, "${kernel}", 0.5, "parameters", ${held ? "1, 1" : ","}${shape === "" ? "" : `, ${shape}`})`);

/** Every row but the shape's, which names ν for the Matérn and is absent for the RBF. */
const withoutShape = (rows: string): string => JSON.stringify(JSON.parse(rows).filter((row: unknown[]) => row[0] !== "nu"));

const MATERN = (smoothness: number): KernelSettings => ({ kind: "matern", amplitude: 1, lengthScale: 1, shape: smoothness, noise: 0 });

describe("Matérn between points whose correlation underflows", () => {
  [
    ["1E200", 1.5],
    ["1E200", 2.5],
    ["1E155", 1.5],
    ["1E154", 2.5],
  ].forEach(([far, smoothness]) => {
    [true, false].forEach((held) => {
      it(`GPR at a distance of ${far}, ν ${smoothness}, ${held ? "held" : "fitted"}, answers as the RBF does`, () => {
        const matern = parameters(String(far), "matern", String(smoothness), held);
        assert.doesNotMatch(matern, /#/);
        assert.equal(withoutShape(matern), withoutShape(parameters(String(far), "rbf", "", held)));
      });
    });
  });

  it("is 0 where exp(−k) is 0, and the plain formula everywhere else", () => {
    [1.5, 2.5].forEach((smoothness) => {
      [Infinity, Number.MAX_VALUE, 1e154, 746].forEach((distance) => {
        assert.equal(correlations(MATERN(smoothness), [[0]], [[distance]])[0]?.[0], 0, `ν ${smoothness} at ${distance}`);
      });
    });
    const k = Math.sqrt(3) * 2;
    assert.equal(correlations(MATERN(1.5), [[0]], [[2]])[0]?.[0], (1 + k) * Math.exp(-k));
  });
});
