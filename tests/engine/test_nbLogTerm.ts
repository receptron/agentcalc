// The negative binomial family's log-likelihood, one observation at a time, against mpmath
// (tests/tools/generate_nb_log_term_reference.py): counts near 1e14 and past, where its ln Γ terms cancel in doubles,
// small counts, α from 1e−8 to 1e8, and means near and far from their counts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { isClose } from "./summaryTable.ts";
import { familyOf } from "../../src/engine/functions/glm-families.ts";
import { negativeBinomialLogTerm } from "../../src/engine/functions/binomialTerm.ts";

// The shares 1/(1 + αμ) and αμ/(1 + αμ), and the total y + 1/α, are rounded before the saddle point reads them.
const LOG_TERM_TOLERANCE = 1e-11;

interface LogTermCase {
  alpha: number;
  y: number;
  mean: number;
  logLikelihood: number;
}

const isNumber = (value: unknown): value is number => typeof value === "number";
const field = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);
const isLogTermCase = (value: unknown): value is LogTermCase => ["alpha", "y", "mean", "logLikelihood"].every((key) => isNumber(field(value, key)));

describe("the negative binomial's log-likelihood term", () => {
  it("matches mpmath where its ln Γ terms cancel and where they do not", () => {
    referenceCases("nb-log-term-reference.json", isLogTermCase).forEach(({ alpha, y, mean, logLikelihood }) =>
      assert.ok(
        isClose(familyOf("negativebinomial", alpha).logLikelihood(y, mean, 1, 1), logLikelihood, LOG_TERM_TOLERANCE, LOG_TERM_TOLERANCE),
        `${alpha} ${y} ${mean}`,
      ),
    );
  });

  it("is the share s/(f + s) of a binomial term, counted from its sides past the largest double", () => {
    assert.equal(negativeBinomialLogTerm(0, 2, 0.25, 0.75), 2 * Math.log(0.25));
    // C(2N, N)/4ᴺ is 1/√(πN) to a share of 1/(8N), and s/(f + s) is ½.
    const huge = 1e308;
    assert.ok(isClose(negativeBinomialLogTerm(huge, huge, 0.5, 0.5), -Math.log(2) - 0.5 * (Math.log(Math.PI) + Math.log(huge)), Number.EPSILON * 4, 0));
    assert.equal(negativeBinomialLogTerm(3, 1, 0, 1), Number.NEGATIVE_INFINITY);
  });
});
