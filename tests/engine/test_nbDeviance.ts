// The negative binomial's half unit deviance, against mpmath (tests/tools/generate_nb_deviance_reference.py): means
// near their counts where the direct logarithms cancel, means far from them, counts near 0 and near the largest
// doubles, and α from tiny to huge. GLM's deviance and log-likelihood at counts near 1e14 are pinned to a fit solved at
// that precision.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { isClose } from "./summaryTable.ts";
import { referenceCases } from "./referenceFixture.ts";
import { familyOf } from "../../src/engine/functions/glm-families.ts";
import { negativeBinomialHalfDeviance } from "../../src/engine/functions/nb-deviance-math.ts";

// A few roundings of the answer itself: the rearranged terms carry no cancellation.
const HALF_DEVIANCE_TOLERANCE = 1e-14;
// The fit's own convergence, on top of the deviance's rounding.
const FIT_TOLERANCE = 1e-12;
const COUNT_UNITS = [1, 3, 1e-6];

interface DevianceCase {
  y: number;
  mean: number;
  alpha: number;
  halfDeviance: number;
}

interface FitCase {
  counts: number[];
  deviance: number;
  logLikelihood: number;
}

const isNumber = (value: unknown): value is number => typeof value === "number";
const field = (value: unknown, key: string): unknown => (typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined);
const isDevianceCase = (value: unknown): value is DevianceCase => ["y", "mean", "alpha", "halfDeviance"].every((key) => isNumber(field(value, key)));
const isFitCase = (value: unknown): value is FitCase => {
  const counts = field(value, "counts");
  return Array.isArray(counts) && counts.every(isNumber) && isNumber(field(value, "deviance")) && isNumber(field(value, "logLikelihood"));
};

const glmRow = (counts: readonly number[], units: number, label: string): unknown => {
  const rows = counts.map((y, row) => [y, units * (row + 1)]);
  return spilledBeside(`=GLM(A1:A${counts.length},B1:B${counts.length},"negativebinomial")`, rows).find((row) => row[0] === label)?.[1];
};

describe("the negative binomial's half deviance", () => {
  it("matches mpmath from tiny to huge counts, means and α", () => {
    referenceCases("nb-deviance-reference.json", isDevianceCase).forEach(({ y, mean, alpha, halfDeviance }) =>
      assert.ok(isClose(negativeBinomialHalfDeviance(y, mean, alpha), halfDeviance, HALF_DEVIANCE_TOLERANCE, 0), `${y} ${mean} ${alpha}`),
    );
  });

  it("is what the family's deviance doubles", () => {
    referenceCases("nb-deviance-reference.json", isDevianceCase)
      .filter(({ alpha }) => alpha === 1)
      .forEach(({ y, mean, halfDeviance }) =>
        assert.ok(isClose(familyOf("negativebinomial", 1).deviance(y, mean, 1), 2 * halfDeviance, HALF_DEVIANCE_TOLERANCE, 0)),
      );
  });

  it("is 0 where the mean is the count", () => {
    [1e-20, 1, 7, 1e14, 1e300].forEach((y) =>
      [1e-300, 1, 1e308].forEach((alpha) => assert.equal(negativeBinomialHalfDeviance(y, y, alpha), 0, `${y} ${alpha}`)),
    );
  });
});

describe("GLM's negative-binomial deviance at counts near 1e14", () => {
  it("is the fit's deviance in any units of x", () => {
    referenceCases("nb-deviance-fit-reference.json", isFitCase).forEach(({ counts, deviance }) =>
      COUNT_UNITS.forEach((units) => assert.ok(isClose(glmRow(counts, units, "Deviance"), deviance, FIT_TOLERANCE, 0), `${units}`)),
    );
  });

  it("is the fit's log-likelihood in any units of x, where its ln Γ terms cancel in doubles", () => {
    referenceCases("nb-deviance-fit-reference.json", isFitCase).forEach(({ counts, logLikelihood }) =>
      COUNT_UNITS.forEach((units) => assert.ok(isClose(glmRow(counts, units, "Log-Likelihood"), logLikelihood, FIT_TOLERANCE, 0), `${units}`)),
    );
  });
});
