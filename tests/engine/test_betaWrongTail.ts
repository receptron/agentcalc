// The incomplete beta beside one shape far larger than the other (#288): x and the turning point both rounded towards 1
// and compared equal, so the tail past the turn was taken where x lay below it. Reference values from
// `uv run tests/tools/generate_beta_wrong_tail_reference.py`; generated cases print their seed, rerun one with
// BETA_WRONG_TAIL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose, closeTo } from "./closeness.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials } from "./seededRandom.ts";
import { regularizedBetaFromLogs } from "../../src/engine/functions/special-functions.ts";

const SEED = Number(process.env["BETA_WRONG_TAIL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 400;
const SUM_AGREEMENT = 1e-12;
const REFERENCE_TOLERANCE = 1e-12;
// Shapes this far apart put x and the turn within a double's spacing of 1 for most draws; the rest check the sum.
const HUGE_DECADES = { from: 16, spread: 30 };
const SMALL_DECADES = { from: -3, spread: 6 };
const COMPLEMENT_DECADES = { from: -3, spread: 6 };

describe("the incomplete beta beside one shape far larger than the other", () => {
  it("takes the tail below the turn where x and the turn both round to 1", () => {
    const x = 1e-20;
    closeTo(regularizedBetaFromLogs(Math.log1p(-x), Math.log(x), 1e22, 0.5), 2.0884875837625564e-45, REFERENCE_TOLERANCE, "I_(1-x)(1E22, 0.5)");
  });

  // #193: x^a where 1 − x = 4E-19 and x rounds to 1; before, the first answered outside [0, 1] and the others 1.
  it("stays in [0, 1] and answers x^a-like tails where x rounds to 1", () => {
    const complement = 40 / 1e20;
    const at = (a: number, b: number): number => regularizedBetaFromLogs(Math.log1p(-complement), Math.log(complement), a, b);
    closeTo(at(1e20, 1), 4.2483542552915935e-18, REFERENCE_TOLERANCE, "a = 1E20, b = 1");
    assert.equal(at(1e100, 2), 0);
    assert.equal(at(1e152, 1), 0);
  });

  // Near ½ the reflected values round to the same double where x and the turn do not, so the side is read from x there.
  it("keeps the lower tail's digits where the turn lies just past x near one half", () => {
    const answer = Number(formulaValue("=BETA.DIST(0.5+11*2^(-53),5.1E-15,5.151E-20,TRUE)"));
    closeTo(answer, 1.0099897991030291e-5, REFERENCE_TOLERANCE, "BETA.DIST near ½");
  });

  it(`answers I_x(a, b) and I_(1-x)(b, a) summing to 1 (BETA_WRONG_TAIL_SEED=${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const huge = 10 ** (HUGE_DECADES.from + random() * HUGE_DECADES.spread);
      const small = 10 ** (SMALL_DECADES.from + random() * SMALL_DECADES.spread);
      const complement = Math.min(((small + 1) / huge) * 10 ** (COMPLEMENT_DECADES.from + random() * COMPLEMENT_DECADES.spread), 0.5);
      const [logX, logComplement] = [Math.log1p(-complement), Math.log(complement)];
      const sum = regularizedBetaFromLogs(logX, logComplement, huge, small) + regularizedBetaFromLogs(logComplement, logX, small, huge);
      assert.ok(Math.abs(sum - 1) <= SUM_AGREEMENT, `a ${huge}, b ${small}, 1 - x ${complement}: ${sum}`);
    });
  });
});

describe("BAYES.ABTEST beside a shape far larger than the other", () => {
  it("answers the Gamma(1/2) limit, its complement swapped, and 1/2 for equal arms", () => {
    const limit = (2 * Math.atan(0.1)) / Math.PI;
    assertRelativelyClose(formulaValue("=BAYES.ABTEST(0,1E20,0,1E22,0.5,1)"), limit, "forward");
    assertRelativelyClose(formulaValue("=BAYES.ABTEST(0,1E22,0,1E20,0.5,1)"), 1 - limit, "swapped");
    assertRelativelyClose(formulaValue("=BAYES.ABTEST(10000,1E80,10000,1E80)"), 0.5, "equal arms");
  });
});
