// MINIMIZE and MAXIMIZE with LAMBDA constraints g_ub(x) ≤ 0 and g_eq(x) = 0, checked against scipy 1.18.1's SLSQP
// (fixtures/minimize-nonlinear-reference.json, from tests/tools/generate_minimize_nonlinear_reference.py) in the
// shape test_minimizeConstraints.ts checks linear rows; then the arguments' rules and the search's, both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertLandsOn, expectAsNearAsScipy, hasScipyRuns, LOCATION_TOLERANCE, NO_ROWS, spilled, type ScipyRuns } from "./minimizeConstraintsShared.ts";
import { field, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { isObject } from "./referenceTableCase.ts";
import { constraintAnswer } from "../../src/engine/functions/minimize-constraint-args.ts";
import { constrainedMinimum, NOT_NUMBERS } from "../../src/engine/functions/slsqp-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

interface FeasibleCase extends ScipyRuns {
  formula: string;
  infeasible: false;
  engine_error?: string;
}

interface InfeasibleCase {
  formula: string;
  infeasible: true;
  engine_error?: string;
}

const isReferenceCase = (value: unknown): value is FeasibleCase | InfeasibleCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  if (field(value, "engine_error") !== undefined && typeof field(value, "engine_error") !== "string") return false;
  if (field(value, "infeasible") === true) return true;
  return hasScipyRuns(value);
};

describe("MINIMIZE with LAMBDA constraints agrees with scipy's SLSQP", () => {
  referenceCases("minimize-nonlinear-reference.json", isReferenceCase).forEach((reference) => {
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      if (reference.engine_error !== undefined) {
        assert.deepEqual(answer, [reference.engine_error]);
        return;
      }
      if (reference.infeasible) {
        assert.deepEqual(answer, ["#N/A"]);
        return;
      }
      expectAsNearAsScipy(reference, answer);
    });
  });
});

describe("the LAMBDA constraint arguments", () => {
  const objective = "LAMBDA(p, SUMSQ(p))";

  it("is #NUM! before any call where the budget has no room for the start's values and their first differences", () => {
    // f and g_ub at the start, then two probes per coordinate for each: the default budget fits one coordinate fewer.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0),SEQUENCE(1,10000),,,,,,,,LAMBDA(p,1/0))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0),SEQUENCE(1,9999),,,,,,,,LAMBDA(p,1/0))"), ["#DIV/0!"]);
  });

  it("answers a constraint LAMBDA's own error at the start, f's first, and #VALUE! for one that answers no number", () => {
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , LAMBDA(p, 1/0))`), ["#DIV/0!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${objective}, {3,-1}, , , , , , , , , LAMBDA(p, "one"))`), ["#VALUE!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, NA()), {3,-1}, , , , , , , , LAMBDA(p, 1/0))`), ["#N/A"]);
  });

  it("is #VALUE! when a constraint LAMBDA changes how many values it answers, or answers no number later", () => {
    const changing = "LAMBDA(p, TAKE({1,1}*(INDEX(p,1)-5), 1, IF(INDEX(p,1)>1, 2, 1)))";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, (INDEX(p,1)-3)^2), {0}, , , , , , , , ${changing})`), ["#VALUE!"]);
    const steady = "LAMBDA(p, TAKE({1,1}*(INDEX(p,1)-5), 1, 2))";
    assertLandsOn(`=MINIMIZE(LAMBDA(p, (INDEX(p,1)-3)^2), {0}, , , , , , , , ${steady})`, [3], 0);
    assert.deepEqual(spilled('=MINIMIZE(LAMBDA(p,(INDEX(p,1)-3)^2),{0},,,,,,,,LAMBDA(p,IF(INDEX(p,1)>4,"bad",-1)))'), ["#VALUE!"]);
    // An answer holding an error fails its point before its count is read.
    assertLandsOn("=MINIMIZE(LAMBDA(p,(p-1)^2),0,,,,,,,,LAMBDA(p,IF(p>0.6,HSTACK(1/0,1),p*p-0.25)))", [0.5], 0.25);
  });

  it("is #VALUE! for text at a Jacobian probe, and treats an error there as the probe failing", () => {
    assert.deepEqual(spilled('=MINIMIZE(LAMBDA(p,p^2),0,-1,1,,,,,,LAMBDA(p,IF(p>0,"bad",-1)))'), ["#VALUE!"]);
    // The probe back is taken, but a minimum found on it is not trusted as converged.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,-1,1,,,,,,LAMBDA(p,IF(p>0,1/0,-1)))"), ["#NUM!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,p^2),0.5,-1,1,,,,,,LAMBDA(p,IF(p>0.75,1/0,-1)))", [0], 0);
  });

  it("reads a constraint LAMBDA's answer as its numbers in reading order", () => {
    assert.deepEqual(constraintAnswer(3), [3]);
    assert.deepEqual(
      constraintAnswer([
        [1, 2],
        [3, 4],
      ]),
      [1, 2, 3, 4],
    );
    assert.equal(constraintAnswer(DIV_ZERO_ERROR), DIV_ZERO_ERROR);
    assert.equal(constraintAnswer([[1, NA_ERROR]]), NA_ERROR);
    assert.equal(constraintAnswer("one"), NOT_NUMBERS);
    assert.equal(constraintAnswer([[1, "one"]]), NOT_NUMBERS);
    assert.equal(constraintAnswer([[1, true]]), NOT_NUMBERS);
    assert.equal(constraintAnswer([]), NOT_NUMBERS);
  });

  it("takes g_ub and g_eq after b_eq and no argument past them, and calls them with the start's shape", () => {
    const past = `=MINIMIZE(${objective}, {3,-1}, , , , , , , , LAMBDA(p, -1), LAMBDA(p, 0), LAMBDA(p, 0))`;
    assert.deepEqual(spilled(past), ["#ERROR!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{3;4},,,,,,,,LAMBDA(p,1-INDEX(p,2,1)))", [0, 1], 1);
    assertLandsOn("=MAXIMIZE(LAMBDA(p,-SUMSQ(p)),{3,4},,,,,,,,,LAMBDA(p,INDEX(p,1,1)-1))", [1, 0], -1);
  });

  it("reads many constraint values without spreading them into one call", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0},,,,,,,,LAMBDA(p,SEQUENCE(150000,1,-1,0)))").slice(0, 2), [0, 0]);
  });
});

describe("the search with LAMBDA constraints: cases earlier rounds found", () => {
  it("is #NUM! where a LAMBDA equality repeats a linear one exactly, as their RQ diagonal is within its rounding band (scipy's status 6 test, widened)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-1))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{3,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-1))"), ["#NUM!"]);
  });

  it("is #NUM! where a repeated equality's RQ diagonal is the factor's rounding, whichever side of epsilon it falls", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,0},,,,,,{2,1},0,,LAMBDA(p,2*INDEX(p,1)+INDEX(p,2)))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,0},,,,,,{4,1},0,,LAMBDA(p,4*INDEX(p,1)+INDEX(p,2)))"), ["#NUM!"]);
  });

  it("is #N/A where a LAMBDA equality contradicts a linear twin, as wholly relaxing it stalls short of both", () => {
    // x86_64 scipy 1.18.1: status 4 at nit 44, the rows never met.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-2))"), ["#N/A"]);
  });

  it("is #N/A where the exact augmented step from a row almost flat at the start stalls, as scipy's rounded one does not", () => {
    // x86_64 scipy 1.18.1: status 4 at nit 2, near (2.6E7, 2.6E7), after a first step its solver's rounding gives.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p+2)),{0,0},,,,,,,,LAMBDA(p,0.01*(1-SUMSQ(p))))"), ["#N/A"]);
  });
});

describe("the search with LAMBDA constraints: documented limits", () => {
  it("answers the start where Kraft's absolute tests hold though scipy's NNLS runs out of iterations (status 3)", () => {
    const rows = "{-2,9,9,-2,0;3,20,6,-9,-12;15,8,-15,-4,-18;8,0,-6,2,0;1,-20,-6,10,12}";
    assert.deepEqual(
      spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,1)^4-INDEX(p,1)/2048),{0,0,0,0,0},,,,,,,,LAMBDA(p,MMULT(${rows},TRANSPOSE(p))))`),
      [0, 0, 0, 0, 0, 0, 12],
    );
  });

  it("stops where a first subproblem's multipliers are not unique, as with the linear rows' redundant third row", () => {
    // scipy reaches (1, 0.75); the LAMBDA row's linearisation at the start is the linear example's row x + y ≤ 2.
    assertLandsOn("=MINIMIZE(LAMBDA(p,-INDEX(p,1)-3*INDEX(p,2)+2*INDEX(p,2)^2),{2,0},,,,{1,0;0,1},{1;1},,,LAMBDA(p,SUM(p)-2-INDEX(p,2)^5))", [1, 1], -2);
  });
});

describe("the search with LAMBDA constraints: rows the box keeps out of reach", () => {
  it("is #NUM! for a row no point meets, whose linearisation the box keeps out of reach: scipy stops there too", () => {
    // x86_64 scipy 1.18.1: status 4, then status 6; the third it calls converged, its row missed by its last double.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,1,,,,,,LAMBDA(p,1E-320))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,1,,,,,,,LAMBDA(p,1E-320))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0),{0,0},-1,2.6E-164,,,,,,LAMBDA(p,1E-323-1E-160*SUM(p)))"), ["#NUM!"]);
  });

  it("reaches the minimum past a row the box keeps out of reach at the start, however far the bound beside it", () => {
    // x86_64 scipy 1.18.1 runs out of iterations at (0.5, 0) on both (status 9); the minimum is where the row is met.
    const missed = (top: string): string =>
      `=MINIMIZE(LAMBDA(p,0.25*(INDEX(p,1)-0.5)^2),{0,0},0,HSTACK(1,${top}),,,,,,LAMBDA(p,(1.0000000001-INDEX(p,1)-INDEX(p,1)^4)*2^(-10)+2^60*INDEX(p,2)))`;
    ["2^1004", "2"].forEach((top) => {
      const answer = spilled(missed(top));
      assert.ok(isNumbers(answer), `${top}: ${String(answer)}`);
      const [x = Number.NaN, y = Number.NaN] = answer;
      assert.equal(y, 0, top);
      assert.ok(Math.abs(x + x ** 4 - 1.0000000001) <= LOCATION_TOLERANCE, `${top}: ${x}`);
    });
  });

  it("answers a row a far bound leaves within reach", () => {
    const reached = (top: string): string =>
      `=MINIMIZE(LAMBDA(p,-INDEX(p,1)-INDEX(p,2)-INDEX(p,3)),{0,0,0,0},0,HSTACK(0.4,0.4,0.4,${top}),,,,,,LAMBDA(p,(1-INDEX(p,1)-INDEX(p,2)-INDEX(p,3))*2^(-80)+INDEX(p,4)))`;
    assertLandsOn(reached("2^994"), [0.4, 0.4, 0.4, 0], -1.2);
    assertLandsOn(reached("1"), [0.4, 0.4, 0.4, 0], -1.2);
  });
});

describe("the search with LAMBDA constraints: rows whose linearisation cannot be met", () => {
  it("is #NUM! where scipy stops on its line search at the start of an augmented step (status 8)", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8; the row's miss at 0 is within the feasibility tolerance.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,0,2,,,,,,LAMBDA(p,1E-10*(1-p^3)))"), ["#NUM!"]);
  });

  it("is #NUM! where wholly relaxing a row whose value dwarfs its slope is the augmented minimum (status 8)", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8; a δ a rounding below 1 would move toward 0.0002 and stop there.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.0003*p),0,0,2,,,,,,LAMBDA(p,1E-10*(1-p^2)))"), ["#NUM!"]);
  });

  it("is #NUM! where the augmented solve holds δ at 1 though the face's own multipliers lie elsewhere (status 8)", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8, for each: a bound, two opposite rows or a met row force δ = 1, at any scale.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,0,2,,,,,,LAMBDA(p,1E-10*(1+0.1*p-p^2)))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,0,2,,,,,,LAMBDA(p,4.9E-11*(1+0.1*p-p^2)))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,0,2,,,,,,LAMBDA(p,9.9E-11*(1+0.1*p-p^2)))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,-2,2,,,,,,LAMBDA(p,1E-10*HSTACK(1+p-p^2,1-p-p^2)))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,-2,2,,,,,,LAMBDA(p,HSTACK(33E-12*(1+0.1*p-p^2),-p)))"), ["#NUM!"]);
  });

  it("goes on past the start where the bounds keep a row out of reach by less than scipy resolves", () => {
    // x86_64 scipy 1.18.1: x = 0, status 0 — its lsq finds the row met and stops before any search.
    // Relative to the bound: far tighter than the distance to the start at 0.
    const LANDING_SHARE = 1e-9;
    const upper = 0.0001 * (1 - 2 ** -36);
    const [x = 0] = spilled("=MINIMIZE(LAMBDA(p,0),0,0,0.0001*(1-2^(-36)),,,,,,LAMBDA(p,2^(-31)*(1-10000*p)))");
    assert.ok(Math.abs(Number(x) - upper) <= upper * LANDING_SHARE, String(x));
  });

  it("answers #N/A where no trial is taken from a point that misses the row, and tries no restoration", () => {
    const usable = [0, Math.sqrt(Number.EPSILON)];
    const calls = { g: 0 };
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: 0, upper: 2 }],
      objective: ([x = 0]) => x,
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          calls.g += 1;
          return usable.includes(x) ? [1 - x] : DIV_ZERO_ERROR;
        },
      },
      evaluations: 100000,
    });
    assert.equal(found, NA_ERROR);
    assert.equal(calls.g, 13);
  });

  it("reaches the row where the start's linearisation asks a step within the box", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,p),0.5,0,3,,,,,,LAMBDA(p,1-p^2))", [1], 1);
  });

  it("is #NUM! where a LAMBDA equality and a linear one outnumber the free coordinates, as scipy stops (status 2)", () => {
    const calls = { objective: 0 };
    const found = constrainedMinimum({
      start: [2],
      box: [{ lower: 0, upper: 3 }],
      objective: ([x = 0]) => {
        calls.objective += 1;
        return x ** 2;
      },
      constraints: { linearEqualities: { coefficients: [[1]], rhs: [1] }, linearInequalities: NO_ROWS, equalities: ([x = 0]) => [x ** 2 + x - 2] },
      evaluations: 100000,
    });
    assert.equal(found, NUM_ERROR);
    assert.equal(calls.objective, 2);
  });
});

describe("MINIMIZE: an augmented step that reaches scipy's point in one move", () => {
  it("keeps a step the box holds where the augmented solve's δ rounds just short of it", () => {
    // x86_64 scipy 1.18.1: status 0 at 0.001, nit 1, for each slope.
    [27, 23, 68, 103].forEach((slope) => {
      const [x] = spilled(`=MINIMIZE(LAMBDA(p,1E-5*p),0,0,0.001,,,,,,LAMBDA(p,1-${String(slope)}*2^(-27)*p-1.00001E12*p^4))`);
      assert.ok(typeof x === "number" && Math.abs(x - 0.001) <= 1e-9, `slope ${String(slope)}: x = ${String(x)}`);
    });
  });

  it("stops where the step after the search settles, before the next subproblem can fail", () => {
    // x86_64 scipy 1.18.1: status 0 at 0.99999999, nit 1.
    const [x] = spilled("=MINIMIZE(LAMBDA(p,p^2-p),0,0,1,,,,,,,LAMBDA(p,(1-p)^4*(1+4*p+10*p^2)))");
    assert.ok(typeof x === "number" && Math.abs(x - 0.99999999) <= 1e-8, `x = ${String(x)}`);
  });
});

describe("MINIMIZE: the augmented step beside a met row", () => {
  it("goes on where met rows are coupled or scaled far from 1, as scipy does", () => {
    // x86_64 scipy 1.18.1: status 0 at x ≈ 0.941798, the other coordinates 0, for each.
    const ROW = "1-0.12*INDEX(p,1)-INDEX(p,1)^2";
    const coupled = (rows: string): string => `=MINIMIZE(LAMBDA(p,INDEX(p,1)),{0,0,0},{0,-2,-2},2,,,,,,LAMBDA(p,HSTACK(${ROW}-2*INDEX(p,2),${rows})))`;
    const scaled = (scale: string): string => `=MINIMIZE(LAMBDA(p,INDEX(p,1)),{0,0},{0,-2},2,,,,,,LAMBDA(p,HSTACK(${ROW}-INDEX(p,2),${scale}*INDEX(p,2))))`;
    [coupled("INDEX(p,2)+INDEX(p,3),-INDEX(p,3)"), coupled("-INDEX(p,3),INDEX(p,2)+INDEX(p,3)"), scaled("2^520"), scaled("2^-550")].forEach((formula) => {
      const [x, ...rest] = spilled(formula);
      const others = rest.slice(0, -2);
      assert.ok(
        typeof x === "number" && Math.abs(x - 0.94179846591) <= 1e-8 && others.every((e) => typeof e === "number" && Math.abs(e) <= 1e-8),
        `${formula}: ${String([x, ...rest])}`,
      );
    });
  });

  it("goes on where a bound stops part of taking that rounding back, as scipy does", () => {
    // x86_64 scipy 1.18.1: status 0 at x ≈ (0.941798, 0, 0).
    const [x, y, z] = spilled(
      "=MINIMIZE(LAMBDA(p,INDEX(p,1)),{0,0,0},{0,-2,0},2,,,,,,LAMBDA(p,HSTACK(1-0.12*INDEX(p,1)-INDEX(p,1)^2-2*INDEX(p,2),INDEX(p,2)+INDEX(p,3))))",
    );
    const near = (value: unknown, target: number): boolean => typeof value === "number" && Math.abs(value - target) <= 1e-8;
    assert.ok(near(x, 0.94179846591) && near(y, 0) && near(z, 0), `x = ${String(x)}, y = ${String(y)}, z = ${String(z)}`);
  });

  it("goes on where the solve leaves a met row a rounding off, as scipy does", () => {
    // x86_64 scipy 1.18.1: status 0 at x ≈ (0.941798, 0).
    const [x, y] = spilled("=MINIMIZE(LAMBDA(p,INDEX(p,1)),{0,0},{0,-2},2,,,,,,LAMBDA(p,HSTACK(1-0.12*INDEX(p,1)-INDEX(p,1)^2-1*INDEX(p,2),INDEX(p,2))))");
    assert.ok(
      typeof x === "number" && Math.abs(x - 0.94179846593) <= 1e-8 && typeof y === "number" && Math.abs(y) <= 1e-8,
      `x = ${String(x)}, y = ${String(y)}`,
    );
  });
});

describe("MINIMIZE: rows met only within the tolerance from the start", () => {
  it("stops within the row's tolerance where the augmented step makes real progress, as Kraft's tests allow", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8, its rounded solve finding no descent; the exact step moves.
    const ROW_TOLERANCE = 1e-9;
    const [x] = spilled("=MINIMIZE(LAMBDA(p,0.0001*p),0,0,2,,,,,,LAMBDA(p,1E-10*(1-p^2)))");
    assert.ok(typeof x === "number" && x > 0 && 1e-10 * (1 - x * x) <= ROW_TOLERANCE, `x = ${String(x)}`);
  });
});

describe("the search with LAMBDA constraints: its budget and a LAMBDA's errors", () => {
  it("calls no LAMBDA again once one has answered something other than numbers", () => {
    const calls = { inequalities: 0, equalities: 0 };
    const free = { lower: -Infinity, upper: Infinity };
    const found = constrainedMinimum({
      start: [0, 0],
      box: [free, free],
      objective: () => 0,
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          calls.inequalities += 1;
          return x > 0 ? NOT_NUMBERS : [-1];
        },
        equalities: ([, y = 0]) => {
          calls.equalities += 1;
          return [y];
        },
      },
      evaluations: 100000,
    });
    assert.equal(found, VALUE_ERROR);
    assert.deepEqual(calls, { inequalities: 2, equalities: 1 });
  });

  it("stays within its evaluation budget, counting the constraint LAMBDA's calls, the rejected trial's too", () => {
    const budget = 10;
    const calls = { f: 0, g: 0, rejected: 0 };
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -Infinity, upper: Infinity }],
      objective: ([x = 0]) => {
        calls.f += 1;
        return (x - 1) ** 2;
      },
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          calls.g += 1;
          calls.rejected += x > 0.1 ? 1 : 0;
          return x > 0.1 ? DIV_ZERO_ERROR : [-1];
        },
      },
      evaluations: budget,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && !found.converged, JSON.stringify(found));
    assert.equal(found.evaluations, calls.f + calls.g);
    assert.ok(found.evaluations <= budget && calls.rejected > 0, JSON.stringify(calls));
  });
});

describe("the search with LAMBDA constraints: rejected trials", () => {
  it("rejects even Kraft's eleventh trial where a constraint LAMBDA fails there", () => {
    const usable = [0, Math.sqrt(Number.EPSILON)];
    const rejected: number[] = [];
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -Infinity, upper: Infinity }],
      objective: ([x = 0]) => (x - 1) ** 2,
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          if (usable.includes(x)) return [-1];
          rejected.push(x);
          return DIV_ZERO_ERROR;
        },
      },
      evaluations: 100000,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.x[0] === 0 && !found.converged, JSON.stringify(found));
    assert.equal(rejected.length, 11, String(rejected));
  });

  it("carries a search whose trials all failed into a fresh start, still refusing its point", () => {
    const g = "LAMBDA(p,IF(AND(p>1,p<>1+2^(-26)),1/0,p-1-0.375*p^4))";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-10*p+4.9996*p^2),0,,,,,,,,${g})`), ["#NUM!"]);
  });

  it("never takes a point where a constraint LAMBDA fails, and goes on to the minimum where it holds", () => {
    const failures = { count: 0 };
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -Infinity, upper: Infinity }],
      objective: ([x = 0]) => (x - 1) ** 2,
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          failures.count += x > 0.6 ? 1 : 0;
          return x > 0.6 ? DIV_ZERO_ERROR : [x * x - 0.25];
        },
      },
      evaluations: 100000,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged && Math.abs((found.x[0] ?? Number.NaN) - 0.5) < 1e-6, JSON.stringify(found));
    assert.ok(failures.count > 0);
  });

  it("answers a constraint LAMBDA's error where its difference fails and the box leaves no room behind, and differences no fixed coordinate", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,2,,,,,,LAMBDA(p,IF(p>0,1/0,-1)))"), ["#DIV/0!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),2,0,2,,,,,,LAMBDA(p,IF(p<2,1/0,-1)))"), ["#DIV/0!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,1},{0,-5},{0,5},,,,,,LAMBDA(p,IF(INDEX(p,1)<>0,1/0,INDEX(p,2)-3)))", [0, 0], 0);
  });
});

describe("the search with LAMBDA constraints: no convergence that rests on a LAMBDA's failure", () => {
  // scipy 1.18.1 stops with status 5 on the first and status 6 on the second; each point has descent along the row.
  it("is #NUM! where Kraft's tests hold only after a search shrunk by rejected trials", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,-SUM(p)),{0,0},-1,1,,,,,,LAMBDA(p,SQRT(2E-7-INDEX(p,1))-1))"), ["#NUM!"]);
  });

  it("is #NUM! where Kraft's tests hold on a Jacobian column differenced behind because the LAMBDA failed ahead", () => {
    const formula = "=MINIMIZE(LAMBDA(p,-INDEX(p,2)),{0,0},-1,1,,,,,,,LAMBDA(p,INDEX(p,2)+4096*INDEX(p,1)+SQRT(9/2^30-INDEX(p,1))-3/2^15))";
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });

  it("is #NUM! where the linearised equalities are singular as scipy judges them (status 6); the inequality stops as scipy's (status 0)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p-{1,1})),{0,0},,,,,,,,,LAMBDA(p,(INDEX(p,1)-INDEX(p,2))^4))"), ["#NUM!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p-{1,1})),{0,0},,,,,,,,LAMBDA(p,(INDEX(p,1)-INDEX(p,2))^4))", [0, 0], 2);
  });

  it("judges that rank over the coordinates the box leaves free, as scipy drops fixed ones, and not at all with none free", () => {
    const hidden = "=MINIMIZE(LAMBDA(p,-INDEX(p,2)-INDEX(p,3)),{0,0,0,0},{0,-1,-1,-1},{0,1,1,1},,,,{1E-15,0,0,1E-16},0,,LAMBDA(p,(INDEX(p,2)-INDEX(p,3))^2))";
    assert.deepEqual(spilled(hidden), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),1,1,1,,,,,,,LAMBDA(p,p-1))"), [1, 1, 2]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),1,1,1,,,,,,,LAMBDA(p,p-2))"), ["#N/A"]);
  });

  // Each first case is scipy's status 6 and each second its status 0 (x86_64 scipy 1.18.1); a BLAS's summation order
  // decides between them, so both are #NUM!.
  it("is #NUM! where two rows' RQ diagonal is within the factor's rounding of epsilon, and answers past it", () => {
    const rows = (a: string, b: string): string => `LAMBDA(p,HSTACK((${a}*INDEX(p,1)+${b}*INDEX(p,3))*2^(-52),(4*INDEX(p,1)+3*INDEX(p,3))*2^(-52)))`;
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,2)/2048),{0,0,0},-1,1,,,,,,,${rows("4.601", "2.20075")})`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,2)^2),{0,0,0},-1,1,,,,,,,${rows("2.64", "0.73")})`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,2)^2),{0,0,0},-1,1,,,,,,,${rows("2", "0")})`), [0, 0, 0, 0, 8]);
  });

  it("is #NUM! where one row's norm is within the factor's rounding of epsilon, and answers past it", () => {
    const row = (a: string, b: string): string => `LAMBDA(p,(${a}*INDEX(p,1)+${b}*INDEX(p,2))*2^(-52))`;
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,3)/2048),{0,0,0},-1,1,,,,,,,${row("0.019", "0.999819483706934")})`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,3)^2),{0,0,0},-1,1,,,,,,,${row("0.002", "0.999997999998")})`), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,-INDEX(p,4)/2048),{0,0,0,0},-1,1,,,,,,,LAMBDA(p,(2*INDEX(p,1)+9*INDEX(p,2)+42*INDEX(p,3))/43*2^(-52)))"), [
      "#NUM!",
    ]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,3)^2),{0,0,0},-1,1,,,,,,,${row("0", "1.001")})`), [0, 0, 0, 0, 8]);
  });

  it("is #NUM! where a small pivot below magnifies rounding into a row's diagonal near epsilon, and answers past it", () => {
    const rows = (term: string): string =>
      `LAMBDA(p,HSTACK((INDEX(p,3)${term}*INDEX(p,4))*2^(-52),4*INDEX(p,2)+0.0001*INDEX(p,3)+INDEX(p,4),4*INDEX(p,2)+INDEX(p,4)))`;
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048),{0,0,0,0},-1,1,,,,,,,${rows("+1.030776406408")})`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0},-1,1,,,,,,,${rows("-1.0307764064")})`), ["#NUM!"]);
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0},-1,1,,,,,,,${rows("-2")})`, [0.5, 0, 0, 0], 0);
  });

  it("is #NUM! with more equalities than free variables, in either order, as scipy stops (status 2)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,0},,,,,,,,,LAMBDA(p,HSTACK(INDEX(p,1),INDEX(p,2),SUM(p))))"), ["#NUM!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,0},,,,,,,,,LAMBDA(p,HSTACK(SUM(p),INDEX(p,1),INDEX(p,2))))"), ["#NUM!"]);
  });

  it("is #NUM! where the step that settled was set by a column differenced behind at the point it left", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p),0,-1,1,,,,,,LAMBDA(p,SQRT(SQRT(1E-10-p))-0.5))"), ["#NUM!"]);
  });
});

// A row near ε whose weight on the rows below is 0, above rows that turn by rounding beside a small pivot.
const turningRows = (scale: string, pivot: string): string =>
  `LAMBDA(p,HSTACK((4*INDEX(p,4)-INDEX(p,2))*${scale}*2^(-52),4*INDEX(p,2)+${pivot}*INDEX(p,3)+INDEX(p,4),4*INDEX(p,2)+INDEX(p,4)))`;

// A row orthogonal to the rows below it, its diagonal 1.00001ε, above a block whose turn is too small to count.
const ORTHOGONAL_ABOVE_TURN =
  "LAMBDA(p,HSTACK((4*INDEX(p,4)-3*INDEX(p,2))*0.200002*2^(-52),4*INDEX(p,2)+2^(-35)*INDEX(p,3)+3*INDEX(p,4),4*INDEX(p,2)+3*INDEX(p,4)))";

// Reflectors from below that move only entries right of a small diagonal, or swap columns without rounding: a start
// and the equality rows.
const UNMOVED_SPAN_CASES: [string, string][] = [
  ["{0,0,0,0}", "(0.5*INDEX(p,2)+1.0000152587890625*INDEX(p,4))*2^(-52),INDEX(p,2)+2^(-37)*INDEX(p,3),INDEX(p,2)"],
  ["{0,0,0,0}", "(INDEX(p,2)+1.5*INDEX(p,4))*2^(-52),INDEX(p,2)+192*2^(-52)*INDEX(p,3),INDEX(p,2)"],
  ["{0,0,0,0}", "(1.5*INDEX(p,2)+INDEX(p,3))*2^(-52),INDEX(p,3)+192*2^(-52)*INDEX(p,4),INDEX(p,3)"],
  ["{0,0,0,0,0}", "INDEX(p,2)+INDEX(p,3)+INDEX(p,4),1.5*2^(-52)*INDEX(p,3),INDEX(p,4)+192*2^(-52)*INDEX(p,5),INDEX(p,4)"],
];

describe("the search with LAMBDA constraints: the rank test's rounding and the Jacobian's size", () => {
  it("is #NUM! where two pivots below carry rounding into a row's diagonal near epsilon, and answers past it", () => {
    const rows = (factor: string): string =>
      `LAMBDA(p,HSTACK((INDEX(p,3)+${factor}*INDEX(p,5))*2^(-52),0.002*INDEX(p,3)-INDEX(p,4),4*INDEX(p,2)+0.0001*INDEX(p,4)+INDEX(p,5),4*INDEX(p,2)+INDEX(p,5)))`;
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048),{0,0,0,0,0},-1,1,,,,,,,${rows("1.030776408")})`), ["#NUM!"]);
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0,0},-1,1,,,,,,,${rows("2")})`, [0.5, 0, 0, 0, 0], 0);
  });

  it("is #NUM! where the rows below can turn by rounding past a row's diagonal near epsilon, and answers past it", () => {
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048),{0,0,0,0},-1,1,,,,,,,${turningRows("0.24253562503657553", "1E-12")})`), ["#NUM!"]);
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0},-1,1,,,,,,,${turningRows("0.4850712500731511", "1E-12")})`, [0.5, 0, 0, 0], 0);
    // A turn too small to count: the diagonal stays within a millionth of ε of where rounding could take it.
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0},-1,1,,,,,,,${turningRows("0.24253562503657553", "1E-10")})`, [0.5, 0, 0, 0], 0);
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-0.5)^2),{0,0,0,0},-1,1,,,,,,,${ORTHOGONAL_ABOVE_TURN})`, [0.5, 0, 0, 0], 0);
  });

  it("answers where the rows below are already triangular, so no rounding reaches a small diagonal above them", () => {
    const formula = "=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(1.5*2^(-52)*INDEX(p,2),5e-14*INDEX(p,3)+INDEX(p,4),INDEX(p,4))))";
    assertLandsOn(formula, [1, 0, 0, 0], 0);
  });

  it("answers where the rows below share no column with a small diagonal above them, though their reflector turns", () => {
    ["3*2^(-46)*INDEX(p,4)+INDEX(p,3),INDEX(p,3)", "3*2^(-46)*INDEX(p,3)+INDEX(p,4),INDEX(p,4)"].forEach((rows) =>
      assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(1.5*2^(-52)*INDEX(p,2),${rows})))`, [1, 0, 0, 0], 0),
    );
  });

  it("answers where the reflectors from below move only entries right of a small diagonal, or swap without rounding", () => {
    UNMOVED_SPAN_CASES.forEach(([start, rows]) => {
      const found = spilled(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),${start},,,,,,,,,LAMBDA(p,HSTACK(${rows})))`);
      assert.ok(isNumbers(found) && Math.abs((found[0] ?? 0) - 1) < LOCATION_TOLERANCE, JSON.stringify(found));
    });
  });

  it("answers equalities of very different sizes that do not couple, in either order", () => {
    ["INDEX(p,2),1E-10*INDEX(p,3),1E5*INDEX(p,4)", "1E-10*INDEX(p,3),INDEX(p,2),1E5*INDEX(p,4)"].forEach((rows) =>
      assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(${rows})))`, [1, 0, 0, 0], 0),
    );
  });

  it("is #NUM! where the constraints' Jacobian would outgrow a table, before differencing it", () => {
    const calls = { g: 0 };
    const free = { lower: -Infinity, upper: Infinity };
    const found = constrainedMinimum({
      start: [0, 0],
      box: [free, free],
      objective: () => 0,
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: () => {
          calls.g += 1;
          return Array<number>(MAX_TABLE_CELLS / 2 + 1).fill(-1);
        },
      },
      evaluations: 100000,
    });
    assert.equal(found, NUM_ERROR);
    assert.equal(calls.g, 1);
  });

  it("keeps linear rows alone however many cells their Jacobian has", () => {
    const formula = "=MINIMIZE(LAMBDA(p,0),SEQUENCE(1,32,0,0),,,,SEQUENCE(32768,32,0,0),SEQUENCE(32768,1,1,0),SEQUENCE(1,32,0,0),0)";
    assert.deepEqual(spilled(formula), [...Array<number>(33).fill(0), 33]);
  });
});

describe("the search with LAMBDA constraints: which reflectors reach a row's diagonal", () => {
  it("answers a triangle no reflector touches, however large the entries right of a diagonal", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0},,,,,,,,,LAMBDA(p,HSTACK(INDEX(p,2)+2^46*INDEX(p,3),2^46*INDEX(p,3))))", [1, 0, 0], 0);
  });

  it("answers where exact swaps leave a unit pivot, or untouched entries make one, beside entries of 2^46", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0},,,,,,,,,LAMBDA(p,HSTACK(2^46*INDEX(p,2)+INDEX(p,3),2^46*INDEX(p,2))))", [1, 0, 0], 0);
    const rows = "INDEX(p,2)+2^46*INDEX(p,4),0.5*INDEX(p,2)+INDEX(p,3),2^46*INDEX(p,4)";
    assertLandsOn(`=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(${rows})))`, [1, 0, 0, 0], 0);
    const linked = "INDEX(p,2)+2^43*(3*INDEX(p,3)+4*INDEX(p,4)),2^43*(3*INDEX(p,3)+4*INDEX(p,4))";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,0),{0,0,0,0},,,,,,,,,LAMBDA(p,HSTACK(${linked})))`), [0, 0, 0, 0, 0, 10]);
  });

  it("is #NUM! where a row near epsilon is orthogonal to rows that turn only by a weight cancelling to 0", () => {
    const rows =
      "((6*INDEX(p,3)-7*INDEX(p,2))*976970859901198/2^53)*2^(-52),18*INDEX(p,2)+21*INDEX(p,3)+9E-13*INDEX(p,4)+4*INDEX(p,5),18*INDEX(p,2)+21*INDEX(p,3)+4*INDEX(p,5)";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048),{0,0,0,0,0},-1,1,,,,,,,LAMBDA(p,HSTACK(${rows})))`), ["#NUM!"]);
  });

  it("is #NUM! where an exact swap moves an equal slope's rounding into the prefix", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0),{0,0,0,0},,,,,,{0,0,12,1;0,1,0,0},{0;0},,LAMBDA(p,12*INDEX(p,3)+INDEX(p,4)))"), ["#NUM!"]);
  });

  it("is #NUM! where a reflector's own diagonal column links a row near epsilon to rows that turn", () => {
    const rows = "1.0000026*2^(-52)*INDEX(p,5),3*INDEX(p,2)+4*INDEX(p,3)+1.6E-13*INDEX(p,4),3*INDEX(p,2)+4*INDEX(p,3)";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,-INDEX(p,1)/2048),{0,0,0,0,0},-1,1,,,,,,,LAMBDA(p,HSTACK(${rows})))`), ["#NUM!"]);
  });
});

describe("the search with LAMBDA constraints: scipy's iteration limit", () => {
  // x86_64 scipy 1.18.1: status 9 after 100 iterations near x = 100 for 108; status 0 at (10, 0.0248249579) for 8.
  const program = (edge: number): string =>
    `=MINIMIZE(LAMBDA(p,-INDEX(p,2)/2048),{0,0},-1,150,,,,,,,LAMBDA(p,EXP(MAX(0,${edge}-INDEX(p,1)))+1+MIN(0,${edge}-INDEX(p,1))))`;

  it("is #NUM! where the equality is first met past scipy's 100 iterations", () => {
    assert.deepEqual(spilled(program(108)), ["#NUM!"]);
  });

  it("stops where scipy does when the equality is met within them", () => {
    assertLandsOn(program(8), [10, 0.0248249579], -0.0248249579 / 2048);
  });

  it("checks the 100th move as scipy does, and is #NUM! where it misses the row", () => {
    // x86_64 scipy 1.18.1: status 0 at 100 (nit 99) and at 101 (nit 100), status 9 for the edge at 100.
    const flat = (edge: number): string => `=MINIMIZE(LAMBDA(p,0),0,-1,150,,,,,,,LAMBDA(p,EXP(MAX(0,${edge}-p))+1+MIN(0,${edge}-p)))`;
    assert.deepEqual(spilled(flat(98)), [100, 0, 400]);
    assert.deepEqual(spilled(flat(99)), [101, 0, 404]);
    assert.deepEqual(spilled(flat(100)), ["#NUM!"]);
  });

  it("takes after the 100th move only its own test, not a stationary point's", () => {
    // x86_64 scipy 1.18.1: status 0 at 100 (nit 100) for 98; status 9 at 101 for 99, where f still moved.
    const sloped = (edge: number): string => `=MINIMIZE(LAMBDA(p,p/1000),0,-1,150,,,,,,,LAMBDA(p,EXP(MAX(0,${edge}-p))+1+MIN(0,${edge}-p)))`;
    assert.deepEqual(spilled(sloped(98)), [100, 0.1, 400]);
    assert.deepEqual(spilled(sloped(99)), ["#NUM!"]);
  });
});

describe("the search with LAMBDA constraints: scipy's least-distance denominator", () => {
  // x86_64 scipy 1.18.1: status 4 from 2^26 up, where fac = 1/(1 + 2^2k) reaches ε, a row off by 1E-9 either way too.
  const program = (power: number): string =>
    `=MINIMIZE(LAMBDA(p,INDEX(p,1)*(INDEX(p,1)-2)/4096-2^${power}*INDEX(p,2)),{0,0},,,,,,,,LAMBDA(p,INDEX(p,2)+INDEX(p,2)^4))`;

  it("is #NUM! where the active row's distance leaves scipy no denominator", () => {
    assert.deepEqual(spilled(program(30)), ["#NUM!"]);
    const offset = (shift: string): string => program(30).replace("INDEX(p,2)^4)", `INDEX(p,2)^4+${shift})`);
    assert.deepEqual(spilled(offset("1E-9")), ["#NUM!"]);
    assert.deepEqual(spilled(offset("-1E-9")), ["#NUM!"]);
  });

  it("is #NUM! where the start's denominator is lost, though a move from it would find a point Kraft's tests accept", () => {
    // x86_64 scipy 1.18.1: status 4 at nit 1, at the start, for each: a missed equality or row leaves its retry no relief.
    const weight = "((1-INDEX(p,1))^2*1023+1)/1024";
    const f = `LAMBDA(p,INDEX(p,1)^2/2-INDEX(p,1)+INDEX(p,3)*(INDEX(p,3)-2)/4096-2^30*INDEX(p,2)*${weight})`;
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,,,,,,,LAMBDA(p,INDEX(p,2)*${weight}))`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,,,,,,,LAMBDA(p,INDEX(p,2)*${weight}),LAMBDA(p,1-INDEX(p,1)))`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,,,,,,,LAMBDA(p,INDEX(p,2)*${weight}+1E-6))`), ["#NUM!"]);
  });

  it("is #NUM! where the search after a lost first denominator parts from scipy's, which answers", () => {
    // x86_64 scipy 1.18.1: status 0 near y = 1 (nit 13) through its retry.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,INDEX(p,2)*(INDEX(p,2)-2)/4096),{0,0},,,,,,,,LAMBDA(p,1-INDEX(p,1)/2^26-INDEX(p,1)^4))"), ["#NUM!"]);
  });

  it("is #N/A where wholly relaxing the rows is the augmented minimum, though scipy's rounded solve moves on", () => {
    // x86_64 scipy 1.18.1: status 0 at (8, 1.4E8) (nit 5); its first lsei answers δ past 1, which lsq clamps.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,2^31*INDEX(p,1)),{0,0},,,,,,,,LAMBDA(p,2^27-INDEX(p,2)),LAMBDA(p,INDEX(p,1)-8))"), ["#N/A"]);
  });

  it("is #NUM! where two active rows' terms of scipy's denominator cancel", () => {
    // x86_64 scipy 1.18.1: status 4 at nit 1, at the start; fac ≈ 4.5E-13 against terms of hᵀy near ±8192.
    const rows = "INDEX(p,1),INDEX(p,2)/16384-INDEX(p,1)+INDEX(p,2)^4";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,INDEX(p,3)*(INDEX(p,3)-2)/4096-2^20*(INDEX(p,1)+INDEX(p,2))),{0,0,0},,,,,,,,LAMBDA(p,HSTACK(${rows})))`), [
      "#NUM!",
    ]);
  });

  it("is #NUM! where the active upper side the step stops one double inside carries a cancelling term", () => {
    const f = "LAMBDA(p,-524288*(INDEX(p,1)+INDEX(p,2))-INDEX(p,3)/2048)";
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,HSTACK(2^(-60),1000,1),,,,,,LAMBDA(p,INDEX(p,2)/600-INDEX(p,1)))`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,HSTACK(0,1000,1),,,,,,LAMBDA(p,INDEX(p,2)/600-INDEX(p,1)))`), ["#NUM!"]);
  });

  it("is #NUM! where the active lower side the step stops at carries a cancelling term, mirrored", () => {
    const f = "LAMBDA(p,524288*INDEX(p,1)-524288*INDEX(p,2)-INDEX(p,3)/2048)";
    const lower = 'HSTACK(-2^(-60),"-inf","-inf")';
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},${lower},HSTACK("inf",1000,1),,,,,,LAMBDA(p,INDEX(p,1)+INDEX(p,2)/600))`), ["#NUM!"]);
  });

  it("counts only the free coordinates in the denominator's rounding", () => {
    const fixedBeyond = (count: number): string =>
      `=MINIMIZE(LAMBDA(p,-2^23*INDEX(p,2)),SEQUENCE(1,${count},0,0),IF(SEQUENCE(1,${count})>2,0,-1),IF(SEQUENCE(1,${count})>2,0,1),,,,,,LAMBDA(p,INDEX(p,2)+INDEX(p,2)^4))`;
    assert.deepEqual(spilled(fixedBeyond(2)), [0, 0, 0, 6]);
    assert.deepEqual(spilled(fixedBeyond(15)), [...Array.from({ length: 15 }, () => 0), 0, 6]);
  });

  it("stops where Kraft's tests do while the denominator is resolved", () => {
    assert.deepEqual(spilled(program(20)), [0, 0, 0, 6]);
  });
});

describe("the search with LAMBDA constraints: the step scipy measures", () => {
  it("tests and learns from the step itself where x + s rounds part of it away, as scipy reaches z ≈ 1", () => {
    const f =
      "LAMBDA(p,-16*INDEX(p,2)+10000000*INDEX(p,2)^2+((INDEX(p,1)-34359738368)/65536)^2-0.000003*(INDEX(p,1)-34359738368)-4000000*INDEX(p,2)*INDEX(p,3)+INDEX(p,3)^2)";
    assertLandsOn(
      `=MINIMIZE(${f},{34359738368,0,0},,,,,,,,,LAMBDA(p,INDEX(p,2)-0.0000005))`,
      [34359738406.738174, 5e-7, 1.000055446717467],
      -1.0001213620525657,
      1e-6,
    );
  });
});

describe("the search with LAMBDA constraints: scipy's least-squares rank test", () => {
  it("is #NUM! where the curvature left by the equalities loses rank at √ε, as scipy's status 7", () => {
    const f = "LAMBDA(p,MAX(-INDEX(p,1),-1E18+(INDEX(p,2)-2E16)^2/4.096E19))";
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,1E16,0},,,,,,,,,LAMBDA(p,INDEX(p,3)))`), ["#NUM!"]);
  });

  it("is #NUM! where the learned curvature leaves the subproblem unsolved and fails the test, rather than starting afresh", () => {
    const f = "LAMBDA(p,INDEX(p,1)^2/2-INDEX(p,1)+INDEX(p,2)-INDEX(p,1)*INDEX(p,3)/2048)";
    const g = "LAMBDA(p,(1+1E155*INDEX(p,1))*INDEX(p,2))";
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},-2,2,,,,,,,${g})`), ["#NUM!"]);
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,0,0},,,,,,,,,${g})`), ["#NUM!"]);
  });

  it("is #NUM! where a diagonal of the least-squares factor falls below ε with an inequality, as scipy's status 5", () => {
    const f = "LAMBDA(p,MAX(-INDEX(p,1),-1E35+(INDEX(p,2)-2E33)^2/4.096E36))";
    assert.deepEqual(spilled(`=MINIMIZE(${f},{0,1E33,0},,,,,,,,LAMBDA(p,INDEX(p,3)))`), ["#NUM!"]);
  });
});

describe("the search with LAMBDA constraints: calls and linear rows", () => {
  it("counts the equality LAMBDA's calls with the inequality's", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,2,,,,,,LAMBDA(p,p-1),LAMBDA(p,p))"), [0, 0, 6]);
  });

  it("keeps the comparison of linear rows alone where their squares overflow", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,,,,,{1;1},{2E155;1})"), ["#N/A"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,IF(p>1,1/0,0)),0,0,,,,,{1;1},{2E155;1})"), ["#N/A"]);
  });
});
