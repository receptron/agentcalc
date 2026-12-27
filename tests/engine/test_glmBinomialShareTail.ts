/**
 * GLM's binomial fits under the share links (logit, probit, cloglog) whose shares lie a few counts from 1 or 0, against
 * tests/tools/generate_glm_binomial_share_reference.py's high-precision maxima and standard errors.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spilledBeside } from "./formulaAnswers.ts";
import { STEP_SHARE } from "../../src/engine/functions/glm-settle-math.ts";

interface ShareCase {
  name: string;
  link: string;
  rows: number[][];
  coefficients: number[];
  errors: number[];
}

const isShareCase = (value: unknown): value is ShareCase =>
  typeof value === "object" && value !== null && "name" in value && "link" in value && "rows" in value && "coefficients" in value && "errors" in value;

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/glm-binomial-share-reference.json", import.meta.url), "utf8"));
const CASES: ShareCase[] =
  typeof fixture === "object" && fixture !== null && "cases" in fixture && Array.isArray(fixture.cases) ? fixture.cases.filter(isShareCase) : [];
// IRLS stops once a predictor moves by at most this share of its size, and probit's and cloglog's Fisher steps close in
// on the maximum only linearly.
const RELATIVE_TOLERANCE = STEP_SHARE;

/** The constant's and the slope's coefficient and error, in the reference's order. */
function fitOf({ link, rows }: ShareCase): { coefficients: number[]; errors: number[] } {
  const end = rows.length;
  const table = spilledBeside(`=GLM(A1:A${end},B1:B${end},"binomial","${link}",TRUE,,,C1:C${end})`, rows);
  const [constant = [], slope = []] = ["const", "x1"].map((name) => table.find((row) => row[0] === name));
  return { coefficients: [Number(constant[1]), Number(slope[1])], errors: [Number(constant[2]), Number(slope[2])] };
}

const relativeGap = (value: number, reference: number): number => Math.abs(value / reference - 1);

describe("GLM's binomial share links a few counts from all successes or all failures", () => {
  it("has a reference for every case and link", () => assert.equal(CASES.length, 14));

  CASES.forEach((reference) => {
    it(`fits ${reference.name} under ${reference.link} to the reference's coefficients and standard errors`, () => {
      const fit = fitOf(reference);
      const gaps = [
        ...fit.coefficients.map((value, at) => relativeGap(value, reference.coefficients[at] ?? Number.NaN)),
        ...fit.errors.map((value, at) => relativeGap(value, reference.errors[at] ?? Number.NaN)),
      ];
      assert.ok(
        gaps.every((gap) => gap <= RELATIVE_TOLERANCE),
        `${JSON.stringify(fit)} gaps ${gaps.join(", ")}`,
      );
    });
  });
});
