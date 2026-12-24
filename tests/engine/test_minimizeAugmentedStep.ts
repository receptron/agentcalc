// MINIMIZE with a constraint LAMBDA where scipy's augmented step decides the move: one move to scipy's point, a step
// beside a met row, and rows met only within the tolerance from the start.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilled } from "./minimizeConstraintsShared.ts";
describe("MINIMIZE: an augmented step that reaches scipy's point in one move", () => {
  it("keeps a step the box holds where the augmented solve's δ rounds just short of it", () => {
    // x86_64 scipy 1.18.1: status 0 at 0.001, nit 1, for each slope.
    [27, 23, 68, 103].forEach((slope) => {
      const [x] = spilled(`=MINIMIZE(LAMBDA(p,1E-5*p),0,0,0.001,,,,,,LAMBDA(p,1-${String(slope)}*2^(-27)*p-1.00001E12*p^4))`);
      assert.ok(typeof x === "number" && Math.abs(x - 0.001) <= 1e-9, `slope ${String(slope)}: x = ${String(x)}`);
    });
  });

  it("keeps a held bound where the augmented solve's δ rounds just past the share the step sheds", () => {
    // x86_64 scipy 1.18.1: status 0 at 0.0009999999985857056, nit 1; the feasible interval below the bound is steep.
    const [x] = spilled("=MINIMIZE(LAMBDA(p,1E-5*p),0,0,0.001,,,,,,LAMBDA(p,1-41*2^(-27)*p*(1-500*p)-1.1*EXP(2E10*(p-0.001))))");
    assert.ok(typeof x === "number" && Math.abs(x - 0.001) <= 1e-9, `x = ${String(x)}`);
  });

  it("reads the share the step sheds, not 1 − δ, in the search's first-order change", () => {
    // x86_64 scipy 1.18.1: status 0 at 1.8E-8, nit 1, for slope 11; for 23 its rounded share finds no descent (status 8).
    [11, 23].forEach((slope) => {
      const [x] = spilled(`=MINIMIZE(LAMBDA(p,0.000804*p),0,0,1.8E-8,,,,,,LAMBDA(p,1-p*${String(slope)}*2^(-27)-1.1*EXP(2E10*(p-1.8E-8))))`);
      assert.ok(typeof x === "number" && Math.abs(x - 1.8e-8) <= 1e-12, `slope ${String(slope)}: x = ${String(x)}`);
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
  const ROW_TOLERANCE = 1e-9;
  const NEAR_THE_BOUND = 1.5;
  const rowAt = (scale: number): string => `=MINIMIZE(LAMBDA(p,0.0001*p),0,0,2,,,,,,LAMBDA(p,${String(scale)}*(1-p^2)))`;

  it("stops after the exact first augmented step where the row is within its tolerance, as Kraft's tests allow", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8, its rounded solve finding no descent. The exact step, with B = I and the
    // row active, is d = (ρ²a − g)/(1 + ρ²a²), a = −J/c, J the row's forward difference at 0.
    const [c, g, h, curvature] = [1e-10, 1e-4, 2 ** -26, 1e4];
    const a = -((c * (1 - h * h) - c) / h) / c;
    const d = (curvature * a - g) / (1 + curvature * a * a);
    const [x] = spilled(rowAt(c));
    assert.ok(typeof x === "number" && Math.abs(x / d - 1) <= 1e-9 && c * (1 - x * x) <= ROW_TOLERANCE, `x = ${String(x)}, d = ${String(d)}`);
  });

  it("goes on past scipy's point where the row misses by more than its tolerance, and stops short of the minimum 1", () => {
    // x86_64 scipy 1.18.1: status 0 near 4.2E-5 (1E-6) and 1.1E-5 (1E-8), each missing the row by its scale. The
    // minimum is 1; MINIMIZE meets the row, then Kraft's absolute tests stop it where its next step changes f by less.
    const [atLarge] = spilled(rowAt(1e-6));
    assert.ok(typeof atLarge === "number" && Math.abs(atLarge - 2) <= ROW_TOLERANCE, `1E-6: x = ${String(atLarge)}`);
    // At 1E-8 the corrected first step leaves a row whose next steps settle well short of the far bound.
    const [atSmall] = spilled(rowAt(1e-8));
    assert.ok(
      typeof atSmall === "number" && atSmall > 1 && atSmall < NEAR_THE_BOUND && 1e-8 * (1 - atSmall * atSmall) <= ROW_TOLERANCE,
      `1E-8: x = ${String(atSmall)}`,
    );
  });
});

describe("MINIMIZE: a stall short of a LAMBDA row is #NUM! only where the rows alone could be approached", () => {
  it("is #N/A where the rows contradict, whatever f's scale or the start", () => {
    // p ≥ 1 and p ≤ 0: from −1 the rows alone allow a step to 0, partial progress that proves nothing about meeting both.
    ["20000*p", "p"].forEach((f) =>
      ["0", "-1"].forEach((start) =>
        assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,${f}),${start},,,,{-1;1},{-1;0},,,LAMBDA(p,-1))`), ["#N/A"], `${f} from ${start}`),
      ),
    );
  });

  it("is #N/A where the linear rows contradict beside a LAMBDA row the step could approach", () => {
    // From −1 the missed LAMBDA row falls along +p, but p ≥ 1 is missed and p ≤ 0 holds: no point meets them all.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,20000*p),-1,,,,{-1;1},{-1;0},,,LAMBDA(p,1E-6*(2-p)))"), ["#N/A"]);
  });

  it("is #N/A where a linear row is missed, even where the rows can be met far off (a documented limit)", () => {
    // The rows meet near (5E8, 5E8); the stall is f's, but a missed exact row keeps the old verdict.
    assert.deepEqual(spilled("=MINIMIZE(LAMBDA(p,SUM(p)),{0,0},,,,{-1.00000002,1},-10,{1,-1},0,LAMBDA(p,-1))"), ["#N/A"]);
  });

  it("is #NUM! where f stops the search though the rows alone could be approached, a redundant row in either order", () => {
    // x86_64 scipy 1.18.1: x = 0, status 8; the box already holds −p ≤ 0, and p = 1 meets both rows.
    ["HSTACK(-p,1E-6*(1-p^2))", "HSTACK(1E-6*(1-p^2),-p)"].forEach((rows) =>
      assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,0.0003*p),0,0,2,,,,,,LAMBDA(p,${rows}))`), ["#NUM!"], rows),
    );
  });

  it("is #N/A where the search stalls on trials the LAMBDA fails, not on f", () => {
    const rows = "LAMBDA(p,IF(INDEX(p,2)<0,1/0,1E-6*(1-INDEX(p,1)^2)))";
    assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p,0.0003*INDEX(p,1)+INDEX(p,2)),{0,0},{0,-2},2,,,,,,${rows})`), ["#N/A"]);
  });
});
