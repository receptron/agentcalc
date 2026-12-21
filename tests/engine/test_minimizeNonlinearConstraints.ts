// MINIMIZE and MAXIMIZE with LAMBDA constraints g_ub(x) ≤ 0 and g_eq(x) = 0, checked against scipy 1.18.1's SLSQP
// (fixtures/minimize-nonlinear-reference.json, from tests/tools/generate_minimize_nonlinear_reference.py) in the
// shape test_minimizeConstraints.ts checks linear rows; then the arguments' rules and the search's, both ways.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertLandsOn, field, isNumbers, LOCATION_TOLERANCE, NO_ROWS, scale, spilled } from "./minimizeConstraintsShared.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { constraintAnswer } from "../../src/engine/functions/minimize-constraint-args.ts";
import { constrainedMinimum, NOT_NUMBERS } from "../../src/engine/functions/slsqp-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The calls the budget-10 search makes with six flat rows: none spent on a slope it cannot afford.
const BUDGETED_CALLS = 8;

// How much further than scipy's default run the engine's f may sit from the tight run, relative to max(1, |f|).
const OBJECTIVE_SLACK = 1e-9;
// The search counts a row met within Kraft's accuracy.
const MET_WITHIN = 1e-6;

interface FeasibleCase {
  formula: string;
  infeasible: false;
  x_best: number[];
  fun_best: number;
  x_default: number[];
  fun_default: number;
}

interface InfeasibleCase {
  formula: string;
  infeasible: true;
}

const isReferenceCase = (value: unknown): value is FeasibleCase | InfeasibleCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  if (field(value, "infeasible") === true) return true;
  return (
    field(value, "infeasible") === false &&
    isNumbers(field(value, "x_best")) &&
    typeof field(value, "fun_best") === "number" &&
    isNumbers(field(value, "x_default")) &&
    typeof field(value, "fun_default") === "number"
  );
};

/** Whether `found` sits at scipy's default answer or nearer the tight one, plus `slack`. */
const asNearAsScipy = (found: number, best: number, scipyDefault: number, slack: number): boolean =>
  Math.abs(found - best) <= Math.abs(scipyDefault - best) + slack * scale(best);

describe("MINIMIZE with LAMBDA constraints agrees with scipy's SLSQP", () => {
  referenceCases("minimize-nonlinear-reference.json", isReferenceCase).forEach((reference) => {
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      if (reference.infeasible) {
        assert.deepEqual(answer, ["#N/A"]);
        return;
      }
      assert.ok(isNumbers(answer), String(answer));
      const size = reference.x_best.length;
      const [x, value] = [answer.slice(0, size), answer[size] ?? Number.NaN];
      const context = `x ${String(x)}, f ${value} against scipy's default ${String(reference.x_default)}, ${reference.fun_default}`;
      assert.ok(asNearAsScipy(value, reference.fun_best, reference.fun_default, OBJECTIVE_SLACK), context);
      x.forEach((entry, at) => {
        assert.ok(asNearAsScipy(entry, reference.x_best[at] ?? Number.NaN, reference.x_default[at] ?? Number.NaN, LOCATION_TOLERANCE), context);
      });
    });
  });
});

describe("the LAMBDA constraint arguments", () => {
  const objective = "LAMBDA(p, SUMSQ(p))";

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
  it("keeps the multiplier of a row the relaxed subproblem holds", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0.2},0,2,,,,,,LAMBDA(p,1-SUMSQ(p)))", [1], 1);
  });

  it("moves toward constraints whose linearisations disagree, rather than calling them unmeetable", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2},0,3,,,,1,1,,LAMBDA(p,SUMSQ(p)+INDEX(p,1)-2))", [1], 1);
  });

  it("takes a restoration step however short, judged by what it does to the miss", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{5E-11},,,,,,1,0,,LAMBDA(p,1000*SUM(p)+10000000*SUMSQ(p)))", [0], 0);
  });

  it("restores only to a point where f is finite", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(ABS(SUM(p)-1.235)<0.01,1/0,SUMSQ(p))),{2},,,,,,1,1,,LAMBDA(p,SUMSQ(p)-1))", [1], 1);
  });

  it("meets a LAMBDA equality that repeats a linear one exactly, from a feasible start or not", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-1))", [0.5, 0.5], 0.5);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{3,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-1))", [0.5, 0.5], 0.5);
  });

  it("answers #N/A where a LAMBDA equality contradicts a linear twin", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1},1,,LAMBDA(p,SUM(p)-2))"), ["#N/A"]);
  });

  it("follows f's step past a row with no slope at the start, where scipy calls the rows incompatible", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p+2)),{0,0},,,,,,,,LAMBDA(p,0.01*(1-SUMSQ(p))))", [-2, -2], 0);
  });

  it("searches f's step where restoration reaches only points where f fails, and #NUM! where both do", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(p>0,1/0,(p+2)^2)),0,-3,3,,,,,,LAMBDA(p,1-p^2))", [-2], 0);
    const tried: number[] = [];
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -3, upper: 3 }],
      objective: ([x = 0]) => {
        tried.push(x);
        return Math.abs(x) === 0 || Math.abs(x) === Math.sqrt(Number.EPSILON) ? (x + 2) ** 2 : Number.NaN;
      },
      constraints: { linearEqualities: NO_ROWS, linearInequalities: NO_ROWS, inequalities: ([x = 0]) => [1 - x ** 2] },
      evaluations: 100000,
    });
    assert.equal(found, NUM_ERROR);
    assert.ok(
      tried.some((x) => x < -1),
      String(tried),
    );
  });
});

describe("the search with LAMBDA constraints: its budget and a LAMBDA's errors", () => {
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

describe("the search with LAMBDA constraints: measured and failing rows", () => {
  it("measures a flat row's slope one-sidedly at a bound, two steps in, and counts those calls against the budget", () => {
    const gCalls: number[] = [];
    const calls = { f: 0, g: gCalls };
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: 0, upper: 2 }],
      objective: ([x = 0]) => {
        calls.f += 1;
        return (x - 2) ** 2;
      },
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          calls.g.push(x);
          return [1 - x ** 2];
        },
      },
      evaluations: 100000,
    });
    const step = Math.cbrt(Number.EPSILON);
    assert.ok(!isSpreadsheetErrorValue(found) && Math.abs((found.x[0] ?? Number.NaN) - 2) < 1e-6, JSON.stringify(found));
    assert.ok(calls.g.includes(step) && calls.g.includes(2 * step), String(calls.g));
    assert.equal(found.evaluations, calls.f + calls.g.length);
  });

  it("measures no slope the budget cannot spare, however many rows ask", () => {
    const budget = 10;
    const calls = { count: 0 };
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: 0, upper: 2 }],
      objective: ([x = 0]) => {
        calls.count += 1;
        return (x - 2) ** 2;
      },
      constraints: {
        linearEqualities: NO_ROWS,
        linearInequalities: NO_ROWS,
        inequalities: ([x = 0]) => {
          calls.count += 1;
          return Array.from({ length: 6 }, () => 1 - x ** 2);
        },
      },
      evaluations: budget,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.converged && Math.abs((found.x[0] ?? Number.NaN) - 2) < 1e-6, JSON.stringify(found));
    assert.equal(calls.count, BUDGETED_CALLS);
    assert.equal(found.evaluations, calls.count);
  });
});

describe("the search with LAMBDA constraints: rejected trials and the way back to the rows", () => {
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

  it("restores once from where f's step was first taken past a left-out row, to the rows' crossing", () => {
    const sextic = "LAMBDA(p,10*(1-p^2+16*p^4-256/3*p^6))";
    const answer = spilled(`=MINIMIZE(LAMBDA(p,p/4),0,-0.5,3,,,,,,${sextic})`);
    const x = answer[0];
    const g = (p: number): number => 10 * (1 - p ** 2 + 16 * p ** 4 - (256 / 3) * p ** 6);
    assert.ok(typeof x === "number" && x > 0.5 && g(x) <= MET_WITHIN && g(x - LOCATION_TOLERANCE) > 0, JSON.stringify(answer));
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,IF(p< -0.25,1/0,p/4)),0,-0.5,3,,,,,,${sextic})`), ["#NUM!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,3*p),0,-0.5,3,,,,,,LAMBDA(p,HSTACK(10*(1-MIN(2,p)^2),-p-MAX(1-p,0)^2)))", [1], 3);
  });

  it("answers a constraint LAMBDA's error where its difference fails and the box leaves no room behind, and differences no fixed coordinate", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,2,,,,,,LAMBDA(p,IF(p>0,1/0,-1)))"), ["#DIV/0!"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),2,0,2,,,,,,LAMBDA(p,IF(p<2,1/0,-1)))"), ["#DIV/0!"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0,1},{0,-5},{0,5},,,,,,LAMBDA(p,IF(INDEX(p,1)<>0,1/0,INDEX(p,2)-3)))", [0, 0], 0);
  });
});

describe("the search with LAMBDA constraints: the fallback's edges", () => {
  it("reads restoration's falling miss as falling where its squares overflow, rows repeated or not", () => {
    const row = "1E156*(1-0.5*p^2+0.05*p^4)";
    [row, `${row}*{1,1}`].forEach((g) => {
      const answer = spilled(`=MINIMIZE(LAMBDA(p,0),0,0,3,,,,,,LAMBDA(p,${g}))`);
      const x = answer[0];
      assert.ok(typeof x === "number" && 1 - 0.5 * x ** 2 + 0.05 * x ** 4 <= 0, g + JSON.stringify(answer));
    });
  });

  it("keeps a row with a kink at x, where a central difference's opposite slopes would cancel", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(p+1)^2/16384),0,-65536,65536,,,,,,LAMBDA(p,16384-ABS(p)+MAX(-p-1,0)/2))", [16384], 16386.000061035156);
    assertLandsOn("=MINIMIZE(LAMBDA(p,-65536*p),0,-65536,65536,,,,,,LAMBDA(p,MIN(ABS(p),32768)-16384))", [16384], -1073741824);
  });

  it("measures a row on the side the forward difference probed, a negative slope included", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,p),0,,,,,,,,LAMBDA(p,16384-MAX(p,0)))", [16384], 16384);
    assertLandsOn("=MINIMIZE(LAMBDA(p,(p+10)^2/16384),0,-65536,65536,,,,,,LAMBDA(p,16384-MAX(p,0)-MAX(-p-1,0)/2))", [16384], 16404.00610351564);
  });

  it("measures over a distance set by the coordinates it moves along, not a fixed one's size", () => {
    const row = "LAMBDA(p,LET(t,INDEX(p,1),16384-(t+1.5*MAX(-t-0.0001,0))*EXP(0-MAX(ABS(t)-40000,0)^2)))";
    ["0", "1E10"].forEach((fixed) => {
      assertLandsOn(
        `=MINIMIZE(LAMBDA(p,(INDEX(p,1)+10)^2/16384),{0,${fixed}},{-150000,${fixed}},{150000,${fixed}},,,,,,${row})`,
        [16384, Number(fixed)],
        16404.00610351564,
      );
    });
  });

  it("asks Kraft's stationarity, not the step's length, of a step past a left-out row", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-0.0009*p),0,0,2,,,,,,LAMBDA(p,1-10*p^2-(1250*p)^10))", [2], -0.0018);
  });

  it("brings the retry's restoration back from deep in a row's slack to near its crossing", () => {
    const answer = spilled("=MINIMIZE(LAMBDA(p,0.1*p/(1+10*p)),0,-0.01,2,,,,,,LAMBDA(p,1-1000*p^2))");
    const x = answer[0];
    assert.ok(typeof x === "number" && Math.abs(x - 1 / Math.sqrt(1000)) < LOCATION_TOLERANCE, JSON.stringify(answer));
  });

  it("counts the equality LAMBDA's calls with the inequality's", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,2,,,,,,LAMBDA(p,p-1),LAMBDA(p,p))"), [0, 0, 6]);
  });

  it("searches f's step past a left-out row though an ordinary step settled just before", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-p*(p+1)),-1,-1,2,,,,,,LAMBDA(p,2-p^3))", [2], -6);
  });

  it("keeps the comparison of linear rows alone where their squares overflow", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p^2),0,0,,,,,{1;1},{2E155;1})"), ["#N/A"]);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,IF(p>1,1/0,0)),0,0,,,,,{1;1},{2E155;1})"), ["#N/A"]);
  });

  it("keeps a row whose measured slope is large next to rounding, though the stencil's terms sum past overflow", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-131072*p),0,0,131072,,,,,,LAMBDA(p,2^1005*(MIN(p,100000)/65536-1)))", [65536], -8589934592);
  });

  it("searches f's step past a flat row as any step, backing off where the full step raises f", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-0.0003*p),0,0,1000,,,,,,LAMBDA(p,1-p^2))", [1000], -0.3);
    assertLandsOn("=MINIMIZE(LAMBDA(p,-0.001*p),0,0,4,,,,,,LAMBDA(p,1-p^6))", [4], -0.004);
  });

  it("answers an error on an ordinary step as it is, without the fallback's retry", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,p/4),0,-0.5,3,,,,,,LAMBDA(p,IF(AND(p> -0.5,p< -0.49),1/0,10*(1-p^2))))"), ["#DIV/0!"]);
  });
});
