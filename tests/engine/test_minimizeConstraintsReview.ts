// MINIMIZE with linear constraints: the cases review rounds found, each kept as a regression.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertLandsOn, DIFFERENCE_TOLERANCE, NO_ROWS, spilled } from "./minimizeConstraintsShared.ts";
import { isNumbers } from "./fixtureGuards.ts";
import { constrainedMinimum, type ConstraintSet } from "../../src/engine/functions/slsqp-math.ts";
import { forwardGradient } from "../../src/engine/functions/forward-difference-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// Too few evaluations for a whole search: the bound must hold with a sample at f's domain edge failing.
const EDGE_BUDGET = 6;
// A constant f large enough that summing its own values into a difference would round into a slope.
const CONSTANT_OBJECTIVE = 123456;

describe("cases the review once found", () => {
  it("stops where scipy does when f is linear along its free coordinate (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,INDEX(p,1)+0.01*INDEX(p,2)),{0,0},-1,1,,,,{0.000005,0},5E-10)", [0.0001, -0.01], 0, DIFFERENCE_TOLERANCE);
  });

  it("samples differences inside the box even where the room left rounds", () => {
    const seen: number[] = [];
    const watched = (x: number[]): number => {
      seen.push(x[0] ?? Number.NaN);
      return x[0] ?? 0;
    };
    forwardGradient(watched, [-0.000001], -0.000001, [{ lower: -0.000001, upper: 0.0000001 }]);
    assert.ok(
      seen.every((at) => at >= -0.000001 && at <= 0.0000001),
      String(seen),
    );
  });

  it("judges each constraint's miss on its own, so a repeated row does not double it", () => {
    const once = spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0},0,0,,1,-7E-10)");
    assert.ok(isNumbers(once), String(once));
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{0},0,0,,{1;1},{-7E-10;-7E-10})").slice(0, 2), once.slice(0, 2));
  });

  it("keeps two distinct exact equalities however close", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,0},,,,,,{1,1;1,1.00000015},{1;1})", [1, 0], 1);
  });

  it("answers #N/A for contradictory rows even where f falls along a free coordinate", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.00001*SUMSQ(p)+INDEX(p,2)),{0.5,0},,,,{1,0;-1,0},{0;-1})"), ["#N/A"]);
  });

  it("measures a row's miss exactly, so large terms neither cancel it nor make dependent rows disagree", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{1,1,1,1,1},1,1,,{18000000,18000000,1.000000003,-18000000,-18000000},1)"), ["#N/A"]);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p)),{2,3},,,,,,{1,2;7,14},{1;7})", [0.2, 0.4], 0.2);
  });

  it("differences f one-sidedly where the other side is outside its domain", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(p<0,NA(),(p-1)^2)),{0},,,,-1,0)", [1], 0);
    const free = [{ lower: -Infinity, upper: Infinity }];
    const leftOnly = (x: number[]): number => ((x[0] ?? 0) > 0 ? Infinity : 3 * (x[0] ?? 0));
    const slope = forwardGradient(leftOnly, [0], 0, free);
    assert.ok(!isSpreadsheetErrorValue(slope) && Math.abs((slope[0] ?? 0) - 3) < DIFFERENCE_TOLERANCE, String(slope));
    assert.equal(
      forwardGradient(() => Number.NaN, [0], 0, free),
      NUM_ERROR,
    );
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(ABS(p-5E-6)>5E-6,NA(),-p)),{0},,,,{1;-1},{9E-6;0})", [9e-6], -9e-6);
    assertLandsOn("=MINIMIZE(LAMBDA(p,IF(p>1E-5,NA(),-p)),{0},0,,,1,9E-6)", [9e-6], -9e-6);
  });
});

describe("cases the review once found: where the search stops", () => {
  it("stops where no search could measure a decrease in f, and not before", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100000*SUMSQ(p)),{0,0},0,10,,{-1,-1},-1)", [0.5, 0.5], 50000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1000000+(p-1)^2),{1},1,,,1,2)", [1], 1000000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*SUMSQ(p)),{0,0},,,,,,{3,4},1)", [0.12, 0.16], 400);
    assertLandsOn("=MINIMIZE(LAMBDA(p,100000*SUMSQ(p)),{0,0},,,,{-3,-4},-1)", [0.12, 0.16], 4000);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E8*SUMSQ(p)),{0,0},,,,,,{3,4},1)", [0.12, 0.16], 4000000);
    const farFromIt = spilled("=MINIMIZE(LAMBDA(p,p^10),30,,,,1,31)");
    assert.ok(farFromIt[0] !== 30, `a search whose halvings never came near x is no proof: ${JSON.stringify(farFromIt)}`);
  });

  it("stops where scipy does when f is linear along a row's free direction, far from the row (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.001*INDEX(p,1)+20000*INDEX(p,2)^2),{0,1},,,,{-1,0},1000)", [-0.0010000244141656312, 0], -0.000001000023303767793);
  });

  it("stops at its minimum where large terms of f cancel and leave its gradient noisy", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1000000*(INDEX(p,1)+INDEX(p,2)-1)+(INDEX(p,2)-1)^2),{0,1},,,,,,{1,1},1)", [0, 1], 0);
  });

  it("stops on each coordinate's own scale, not the largest one's", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(x,520*(INDEX(x,1,2)-1)^2),{300000000,0},,,,,,{1,0},300000000)", [300000000, 1], 0);
  });

  it("leaves the start, and stops where scipy does with the steep coordinate a rounding step off (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(x,10000000000000*INDEX(x,1,1)^2+(INDEX(x,1,2)-2)^2),{1E-10,0},,,,{0,1},1)", [-7.450580597249089e-9, 1], 1.000555111512361);
  });

  it("learns curvature from short steps too, so a steep f reaches its equality within the budget", () => {
    const scale = 1e10 + 1;
    assertLandsOn("=MINIMIZE(LAMBDA(x,1000000000*SUMSQ(x)),{0,0},,,,,,{100000,1},1)", [1e5 / scale, 1 / scale], 1e9 / scale);
  });
});

describe("cases the contract rounds found", () => {
  it("checks for descent before answering, so a kink in f does not pass for a minimum", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100*((INDEX(p,1)+1-INDEX(p,2)/20)^2+INDEX(p,2)/20+1E10*MAX(0,INDEX(p,1)-8E-6)^2)),{0,20},,,,,,{0,1},0)", [-1, 0], 0);
  });

  it("lands where an equality fixes a coordinate of far larger curvature", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)-1)^2+1E12*INDEX(p,2)^2),{0,0},,,,,,{0,1},0)", [1, 0], 0);
  });

  it("lands where nothing fixes the coordinate of far larger curvature", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E11*INDEX(p,1)^2+INDEX(p,2)^2),{1,1},,,,{1,0},2)", [0, 0], 0);
  });

  it("lands in a steep valley across the coordinates, whose learned curvature QUADPROG alone reads as flat", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E12*SUM(p)^2+(INDEX(p,1)-1)^2),{0,0},,,,{1,0},5)", [1, -1], 0);
  });

  it("takes a step shorter than 1E-6 before testing its length, as scipy does", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-10*INDEX(p,1,1)-5E-7*INDEX(p,1,2)),{0,0},,,,{1,0;0,1},{5E-7;100})", [5e-7, 5e-7], -5.00000025e-6);
  });

  it("judges each row on its own scale, so an unrelated large row does not loosen it", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100*SUMSQ(p)),{0,0},,,,{0,1},1000000,{1,0},0.0005)", [0.0005, 0], 0.000025);
  });

  it("stops where scipy does after a step that meets a row and leaves f unchanged (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,3*INDEX(p,1,1)^2+0.25*INDEX(p,1,2)^2),{0,4},,,,,,{1,0},1)", [1, 2], 4);
  });

  it("stops after curvature learned on a steep part shrinks the step below 1E-6 (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,EXP(-5000*p)-p),0,,,,1,0.1)", [0.0017704751328981784], -0.0016274336192339985);
    assertLandsOn("=MINIMIZE(LAMBDA(p,EXP(-10000*p)-p),0,,,,1,0.01769)", [0.0006570285030281922], 0.0007443694113340901);
  });

  it("holds the rows' total miss below 1E-6 before stopping, as scipy does, however large x is", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,100*INDEX(p,1)^2+(INDEX(p,2)-3000)^2),{0,3000},,,,,,{0.004,0},0.000002)", [0.0005, 3000], 0.000025);
  });

  it("scales the line search's step as slsqp.c does, so its trials round as scipy's", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(9999999403+0.953586578369141)*p^2),0.125+2^-52,,,,1,2)", [-7.450000241715493e-9], 5.550250029335409e-7);
  });

  it("stops where the eleventh trial crosses a steep minimum to a point of the same height (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,(9999999403+0.953586578369141)*p^2),0.125,,,,1,2)", [-0.125], 156249990.6867748);
  });

  it("lands on one side of a tie at Kraft's acceptance test, where scipy with f scaled by 1−1E-12 lands too (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.9*SUMSQ(p)-0.0022*(INDEX(p,1)-INDEX(p,2))),{0,0},,,,,,{7,7},0)", [0.0022, -0.0022], -9.68e-7);
  });

  it("stops where its exact step meets a row and leaves f unchanged, where scipy's rounded step misses it (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.12*INDEX(p,1)+0.25*INDEX(p,2)^2),{0,64},,,,{-1,0},-6400)", [6400.000000000002, 32], 1024.0000000000002);
  });

  it("stops after a full step that crosses the minimum and changes f by less than 1E-6 (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.89*(p-0.00165)^2),0,,,,1,1)", [0.0029369867379784864], 0.0000014741380287219297);
  });
});

describe("cases the contract rounds found: the penalty, the curvature updates and Kraft's absolute stops", () => {
  it("stops after a first step that a row cuts below 1E-6, as scipy does (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,-10*INDEX(p,1)+2.5E-9*(INDEX(p,2)-100)^2),{0,0},,,,{1,0},5E-7)", [5e-7, 4.999999418942025e-7], 0.00001999999975000003);
  });

  it("keeps a BFGS update however small its curvature beside |s|·|y|, as slsqp.c does, so an equality's normal does not hide it", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.125*(INDEX(p,2)+2E10*INDEX(p,1))^2),{0,0.0048828050494194},,,,,,{1,0},0)", [0, 0], 0);
  });

  it("weighs only the rows QUADPROG holds, so a row 5E-9 clear of the step takes no share of the multipliers (scipy's point)", () => {
    assertLandsOn(
      "=MINIMIZE(LAMBDA(p,10*INDEX(p,1)+18*INDEX(p,2)+8.75*INDEX(p,1)^2+0.25*(INDEX(p,3)-2)^2),{0,0,0},,,,{-1,0,0;0,-1,0;-1,-1,0},{-1;1;-5E-9})",
      [0.9999999999995264, -0.9999999950107094, 1.9999999974158076],
      0.7500000897942058,
    );
  });

  it("stops after an accepted full step that changes f by less than 1E-6 far from the minimum, as scipy does (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1.8E-7*EXP(-10000*p)+0.0001*(p-1)^2),0,,,,1,2)", [0.0019998658945041825], 0.00009960042676783027);
  });

  it("stops short of a projection where Kraft's absolute tests hold, f 2E-6 above it, as scipy does (a documented limit)", () => {
    assertLandsOn(
      "=MINIMIZE(LAMBDA(p,SQRT(1+SUMSQ(p-{0.44159820675849915,0.2402199525386095}))),{0,0},,,,{0.30767496954649687,0.20267800334841013},-1.6041455762460828)",
      [-3.615173782405149, -2.4267411956825145],
      4.956821636712755,
    );
  });

  it("stops after a shortened trial whose step is below 1E-6, as scipy does (a documented limit)", () => {
    assertLandsOn(
      "=MINIMIZE(LAMBDA(p,1E7*INDEX(p,1)^2+(INDEX(p,2)-1)^2),{5E-7,0},,,,{0,1},2)",
      [-1.9529010256826503e-8, 1.0238021715827024e-7],
      0.9999997990533984,
    );
  });

  it("stops after a shortened trial whose change in f is below 1E-6, as scipy does (a documented limit)", () => {
    assertLandsOn(
      "=MINIMIZE(LAMBDA(p,0.001*SUMSQ(p-{1,1})+100*MAX(0,INDEX(p,1)-0.001)^2),{0,0},,,,{0,1},2)",
      [0.0001999999978579581, 0.0001999999978579581],
      0.0019992000800085666,
    );
  });

  it("answers where Kraft's tests stop, as scipy does, without searching on from there", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,1000000000*(INDEX(p,1)-INDEX(p,2))^2+(INDEX(p,2)-2)^2),{1,1},,,,{0,1},1)", [1, 1], 1);
    assertLandsOn("=MINIMIZE(LAMBDA(p,100000000*(INDEX(p,1)-INDEX(p,2))^2+(INDEX(p,2)-2)^2),{0,0},,,,{0,1},1)", [0, 0], 4);
  });

  it("keeps B as LDLᵀ factors, as scipy does, so its shallow curvature across a steep valley survives the updates", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,5E12*(INDEX(p,1)+INDEX(p,2))^2+100*(INDEX(p,2)-1)^2),{2E-6,0},,,,{0,1},2)", [-1, 1], 0);
  });
});

describe("cases the contract rounds found: f's differences, its rounding and its kinks", () => {
  it("differences f with scipy's step, so a large higher derivative turns no slope around", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUM(p)+1E11*MAX(0,INDEX(p,1)-2*INDEX(p,2))^3),{0,0},,,,{0,-1},1,{1,-2},0)", [-2, -1], -3);
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)+1)^2+3E15*MAX(0,INDEX(p,1)-2*INDEX(p,2))^4),{0,0},,,,,,{1,-2},0)", [-1, -0.5], 0);
    assertLandsOn("=MINIMIZE(LAMBDA(p,(INDEX(p,1)+1)^2+2.574E15*MAX(0,INDEX(p,1)-2*INDEX(p,2))^4),{0,0},,,,,,{1,-2},0)", [-1, -0.5], 0);
  });

  it("differences f with scipy's absolute step, not one scaled by |x|", () => {
    const formula = "=MINIMIZE(LAMBDA(p,(INDEX(p,2)-1)^2+1000000*MAX(0,INDEX(p,1)-1000000-INDEX(p,2))^4),{1000000,0},,,,,,{1,-1},1000000)";
    assertLandsOn(formula, [1000001, 1], 0);
  });

  it("moves on where f's rounding hides the slope at x, as Kraft's search does", () => {
    const quadratic = "159.78911267424022*SUMPRODUCT({7.581963351201993},(p-{-0.1772905725197087})^2)+SUMPRODUCT({-19368765.103859387},p)";
    const formula = `=MINIMIZE(LAMBDA(p,${quadratic}),{-0.22945958859068183},,,,{-154.60388573829835;-0.7612160287514168},{245.4424092692913;0.8479641203224071})`;
    assertLandsOn(formula, [7993.434826030003], -77409763809.465);
  });

  it("stops where its step is below x's own rounding, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,1E-11*p),1000000000,,,,-1,0)").slice(0, 2), [1e9, 0.01]);
  });

  it("stops where f's improvement is below f's own rounding, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,100+1E-8*p),1000,,,,-1,0)").slice(0, 2), [1000, 100.00001]);
  });

  it("stops where f's differences vanish at a kink, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.001*(MAX(p)-0.5*SUM(p))),{0,0,0},,,,{1,1,1},3)").slice(0, 4), [0, 0, 0, 0]);
  });

  it("stops where f's differences point uphill at a kink, as scipy does (a documented limit)", () => {
    const uphill = -4.76837158203125e-7;
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,ABS(INDEX(p,1)-INDEX(p,2))-0.5*SUM(p)),{0,0},,,,{1,1},2)").slice(0, 3), [uphill, uphill, -uphill]);
  });

  it("weighs the rows by their multipliers, as scipy does, so a step that leaves f unchanged is shortened, not taken", () => {
    const hinge = "1E10*MAX(0,INDEX(p,1)-0.1+INDEX(p,3)-0.01*(INDEX(p,2)-1))^2";
    assertLandsOn(
      `=MINIMIZE(LAMBDA(p,0.25*(INDEX(p,2)-2)^2+69*INDEX(p,1)^2+0.6*INDEX(p,1)+${hinge}+0.125*INDEX(p,3)^2),{0,0,0},,,,,,{1,0,0},0.1)`,
      [0.1, 2, 0],
      0.75,
    );
  });

  it("stops where f's curvature over the difference step turns its slope around, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,65536*(INDEX(p,1)-INDEX(p,2))^2-0.0005*SUM(p)),{0,0},,,,{1,1},2,{1,-1},0)").slice(0, 3), [0, 0, 0]);
  });

  it("stops where the first-order change is below 1E-6, as scipy does (a documented limit)", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,0.000001*SUMSQ(p-{3,4})),{0,0},,,,{1,1},1)", [0, 0], 0.000025);
    assertLandsOn("=MINIMIZE(LAMBDA(p,1E-8*SUMSQ(p-{30,40})),{0,0},,,,{1,1},1)", [0, 0], 0.000025);
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,0.0005*SQRT((INDEX(p,1)+1E-14)^2+1E-32)-0.0001*INDEX(p,2)),{0,0},,,,{0,1},1)").slice(0, 2), [0, 0]);
  });

  it("stops where f's curvature over the difference step exaggerates its slope past every trial, as scipy does (a documented limit)", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,32768*(INDEX(p,1)-INDEX(p,2))^2+0.00002*SUM(p)),{0,0},-1,1,,,,{1,-1},0)").slice(0, 3), [0, 0, 0]);
  });

  it("stops on a short eleventh trial where a steep coordinate uses up the search, as scipy does (a documented limit)", () => {
    const [x1, x2, value] = spilled("=MINIMIZE(LAMBDA(p,1E11*INDEX(p,1)^2+(INDEX(p,2)-2)^2),{0,0},,,,{0,1},1)");
    assert.ok(Math.abs(Number(x1)) < 1e-6 && Math.abs(Number(x2)) < 1e-6 && Number(value) > 4, String([x1, x2, value]));
  });
});

describe("limits each subproblem carries from QUADPROG", () => {
  it("answers as a nearby program would where rows are so nearly dependent that their combining weights span past 1E8", () => {
    const rows = "{500000,500000;500000,500000.000000005}";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,SUMSQ(p-{1,0})),{0,0},,,,,,${rows},{0;0})`), ["#NUM!"]);
    assertLandsOn(`=MINIMIZE(LAMBDA(p,SUMSQ(p-{0,1})),{0,0},,,,,,${rows},{0;0})`, [0, 0], 1);
    assertLandsOn("=MINIMIZE(LAMBDA(p,SUMSQ(p-{0,1})),{0,0},,,,,,{500000,500000;0,0.000000005},{0;0})", [0, 0], 1);
  });
});

describe("limits each subproblem carries from QUADPROG: a multiplier lost beside large gradient entries the equality cancels", () => {
  const cancelling = (term: string): string => `=MINIMIZE(LAMBDA(p,${term}-SUM(p)),{0,0},0,1,,,,{1,-1},0)`;

  it("answers the minimum, as scipy does, up to the size where the multiplier is still read", () => {
    assertLandsOn(cancelling("2^45*(INDEX(p,1)-INDEX(p,2))"), [1, 1], -2);
  });

  it("stays at the start past it, where scipy reaches (1, 1) (a documented limit)", () => {
    assert.deepEqual(spilled(cancelling("2^46*(INDEX(p,1)-INDEX(p,2))")).slice(0, 3), [0, 0, 0]);
    assert.deepEqual(spilled("=QUADPROG({1,0;0,1},{70368744177663,-70368744177665},,,{1,-1},0,{0,1})"), [0, 0, 0]);
  });

  it("answers the minimum once f drops the terms the equality makes constant", () => {
    assertLandsOn(cancelling("0"), [1, 1], -2);
    assertLandsOn("=QUADPROG({1,0;0,1},{-1,-1},,,{1,-1},0,{0,1})", [1, 1], -1);
  });
});

describe("cases the review once found: the budget and f's domain", () => {
  it("stops at a start that is already the minimum, with a hundred coordinates, within the budget", () => {
    const answer = spilled("=MINIMIZE(LAMBDA(p,SUMSQ(p)),SEQUENCE(1,100,0,0),,,,SEQUENCE(1,100,1,0),1)");
    assert.deepEqual(
      answer.slice(0, 101),
      Array.from({ length: 101 }, () => 0),
    );
  });

  it("evaluates nothing on a budget too small to start", () => {
    const calls = { count: 0 };
    const objective = ([x = 0]: number[]): number => {
      calls.count += 1;
      return x * x;
    };
    const constraints: ConstraintSet = { linearInequalities: { coefficients: [[1]], rhs: [2] }, linearEqualities: { coefficients: [], rhs: [] } };
    const found = constrainedMinimum({ objective, start: [1], box: [{ lower: 0, upper: 2 }], constraints, evaluations: 0 });
    assert.ok(!isSpreadsheetErrorValue(found) && !found.converged && found.evaluations === 0 && calls.count === 0, JSON.stringify(found));
  });

  it("stops where the learned curvature's step is short, which the identity's can overshoot", () => {
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*INDEX(p,1)^2+INDEX(p,2)^2),{1,1},,,,,,{3,1},1)", [3 / 10009, 10000 / 10009], 10000 / 10009);
    assertLandsOn("=MINIMIZE(LAMBDA(p,10000*INDEX(p,1)^2+INDEX(p,2)^2),{2,2},,,,,,{3,2},1)", [3 / 40009, 20000 / 40009], 10000 / 40009);
  });

  it("takes no further sample at f's domain edge, so the budget holds", () => {
    const calls = { count: 0 };
    const objective = ([x = 0]: number[]): number => {
      calls.count += 1;
      return x < 0 ? Infinity : x;
    };
    const constraints: ConstraintSet = { linearInequalities: { coefficients: [[-1]], rhs: [0] }, linearEqualities: { coefficients: [], rhs: [] } };
    const found = constrainedMinimum({ objective, start: [1], box: [{ lower: -Infinity, upper: Infinity }], constraints, evaluations: EDGE_BUDGET });
    assert.ok(!isSpreadsheetErrorValue(found) && found.evaluations <= EDGE_BUDGET && calls.count <= EDGE_BUDGET, JSON.stringify(found));
  });

  it("finds no slope in a constant f differenced one-sidedly at a bound", () => {
    assert.deepEqual(
      forwardGradient(() => CONSTANT_OBJECTIVE, [1], CONSTANT_OBJECTIVE, [{ lower: 1, upper: Infinity }]),
      [0],
    );
    assertLandsOn("=MINIMIZE(LAMBDA(p,123456),{1},1,,,1,2)", [1], CONSTANT_OBJECTIVE);
  });

  it("answers #NUM!, not #N/A, when the rows' miss falls only where f is not finite", () => {
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,IF(INDEX(p,1)<INDEX(p,2),1/0,SUMSQ(p))),{0,0},,,,{0,-1},-1)"), ["#NUM!"]);
  });

  it("stays within its evaluation budget, inside the line search too", () => {
    const budget = 7;
    const found = constrainedMinimum({
      start: [0],
      box: [{ lower: -Infinity, upper: Infinity }],
      objective: ([x = 0]) => (x > 0.1 ? Infinity : (x - 1) ** 2),
      constraints: { linearEqualities: NO_ROWS, linearInequalities: NO_ROWS },
      evaluations: budget,
    });
    assert.ok(!isSpreadsheetErrorValue(found) && found.evaluations <= budget && !found.converged, JSON.stringify(found));
  });
});
