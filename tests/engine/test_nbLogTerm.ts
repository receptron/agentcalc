// The negative binomial family's log-likelihood, one observation at a time, against mpmath
// (tests/tools/generate_nb_log_term_reference.py): counts near 1e14 and past, where its ln Γ terms cancel in doubles,
// counts at their mean with α tiny, α from below the largest double's reciprocal to near the largest, small counts,
// and zero counts whose mean is far below 1.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceCases } from "./referenceFixture.ts";
import { isClose } from "./summaryTable.ts";
import { familyOf } from "../../src/engine/functions/glm-families.ts";
import { spilledBeside } from "./formulaAnswers.ts";

// The Stirling remainders and the logarithms beside the half deviance each round once; nothing in their sum cancels.
const LOG_TERM_TOLERANCE = 1e-13;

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
  it("matches mpmath to a relative share, however small the term", () => {
    referenceCases("nb-log-term-reference.json", isLogTermCase).forEach(({ alpha, y, mean, logLikelihood }) =>
      assert.ok(isClose(familyOf("negativebinomial", alpha).logLikelihood(y, mean, 1, 1), logLikelihood, LOG_TERM_TOLERANCE, 0), `${alpha} ${y} ${mean}`),
    );
  });

  it("gives GLM four counts of 1 the Poisson's log-likelihood where 1/α passes the largest double", () => {
    const table = spilledBeside('=GLM(A1:A4,,"negativebinomial",,,,,1E-309)', [[1], [1], [1], [1]]);
    assert.ok(isClose(table.find((row) => row[0] === "Log-Likelihood")?.[1], -4, LOG_TERM_TOLERANCE, 0));
  });
});
