// The root searches behind IRR and XIRR (src/engine/rateSearch.ts). Excel's searches are checked
// against the digits Excel stops on (formulon's Mac Excel 365 goldens and IronCalc's workbooks), the
// polishing step against the exact roots, and every function against inputs it must refuse.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  aboveMinusOne,
  datedBisection,
  firstRoot,
  isRoot,
  newtonRoot,
  polishedRoot,
  secantSearch,
  type Residual,
  type Series,
} from "../../src/engine/rateSearch.ts";
import { irrSearch } from "../../src/engine/financial-math.ts";

/** The NPV of `values` one period apart, with its slope, as a root search reads it. */
const periodic =
  (values: number[]): Series =>
  (rate) => {
    const value = values.reduce((sum, amount, period) => sum + amount / (1 + rate) ** period, 0);
    const slope = values.reduce((sum, amount, period) => sum - (period * amount) / (1 + rate) ** (period + 1), 0);
    return Number.isFinite(value) && Number.isFinite(slope) ? { value, slope } : null;
  };
const terms = (values: number[]) => (rate: number) => values.reduce((sum, amount, period) => sum + Math.abs(amount) / (1 + rate) ** period, 0);

const DAYS_PER_YEAR = 365;
/** XIRR's later values discounted at a rate, as Excel's search reads them. */
function dated(values: number[], dates: number[]): { first: number; later: Residual } {
  const years = dates.map((date) => (date - (dates[0] ?? 0)) / DAYS_PER_YEAR);
  const later: Residual = (rate) =>
    years.slice(1).reduce<number | null>((total, t, index) => {
      const factor = (rate + 1) ** t;
      return total === null || !Number.isFinite(factor) || factor === 0 ? null : (values[index + 1] ?? 0) / factor + total;
    }, 0);
  return { first: values[0] ?? 0, later };
}
const laterSum = (values: number[]): number => values.slice(1).reduce((sum, value) => value + sum, 0);

const MS_VALUES = [-10000, 2750, 4250, 3250, 2750];
const MS_DATES = [39448, 39508, 39751, 39859, 39904];

describe("datedBisection (Excel's XIRR search)", () => {
  it("stops on the digits Excel answers", () => {
    assert.equal(datedBisection(dated([-1000, 1100], [39448, 39813]), 1100, 0.1), 0.09999999403953552);
    assert.equal(datedBisection(dated([-1000, 500], [39448, 39813]), 500, 0.1), -0.4999999962747097);
    assert.equal(datedBisection(dated(MS_VALUES, MS_DATES), laterSum(MS_VALUES), 0.1), 0.3733625352382659);
    assert.equal(datedBisection(dated(MS_VALUES, MS_DATES), laterSum(MS_VALUES), 10), 0.37336253095418215);
    assert.equal(datedBisection(dated([-1000, 100, 100, 100], [43831, 44197, 44562, 44927]), 300, -0.005), -0.4240471734665332);
  });

  it("negates a positive guess when the first value outweighs the rest, and bisects toward -1", () => {
    assert.equal(datedBisection(dated([100, -50], [43831, 44196]), -50, 0.1), -0.4999999962747097);
  });

  it("is null where it does not settle or the later values cannot be evaluated", () => {
    assert.equal(datedBisection(dated([1, -2.63, 1.695], [40000, 40365, 40730]), laterSum([1, -2.63, 1.695]), 0.1), null);
    assert.equal(datedBisection({ first: -1, later: () => null }, 2, 0.1), null);
  });

  it("settles a positive guess on the bracket alone, as Excel does, even where the residual is not small", () => {
    const settled = datedBisection({ first: 0, later: () => 1 }, 1, 0.1);
    assert.ok(settled !== null && settled > 0 && settled < 1e-8);
  });
});

describe("irrSearch (Excel's IRR search)", () => {
  it("stops on the digits Excel answers", () => {
    assert.equal(irrSearch([1, -2, 1], 0.1, false), 1.091399510766422e-7);
    assert.equal(irrSearch([-70, 12, 15], 0.1, false), -0.44350694133432755);
    assert.equal(irrSearch([-70, 12, 15], 1, true), -0.4435069413349362);
    assert.equal(irrSearch([-5, 1], 0.1, false), -0.8);
  });

  it("restarts from 0.1 when the guess fails", () => {
    assert.equal(irrSearch([-20, 5, 5, 5, 5, 5], 17, true), 0.07930826116414913);
  });

  it("is null when no start settles above -1", () => {
    assert.equal(irrSearch([1, 2, 3], 0.1, true), null);
    assert.equal(irrSearch([0, 0], 0.1, false), null);
  });
});

describe("secantSearch", () => {
  it("settles on a root with the tolerance it met", () => {
    const found = secantSearch((x) => x * x - 2, 1);
    assert.ok(found !== null && Math.abs(found.point - Math.SQRT2) < 1e-7);
    assert.equal(found?.tolerance, 1e-7);
  });

  it("is null without a root, on a flat residual, or where the residual cannot be evaluated", () => {
    assert.equal(
      secantSearch((x) => x * x + 1, 1),
      null,
    );
    assert.equal(
      secantSearch(() => 5, 1),
      null,
    );
    assert.equal(
      secantSearch(() => null, 1),
      null,
    );
    assert.equal(
      secantSearch((x) => (x > 1.5 ? null : x - 2), 1),
      null,
    );
  });
});

describe("newtonRoot", () => {
  it("settles on a root", () => {
    const root = newtonRoot(periodic([-100, 60, 60]), 0.1);
    assert.ok(root !== null && Math.abs(root - 0.13066238629180732) < 1e-7);
  });

  it("may pass below -1 on its way to a root, unless the series stops there", () => {
    const values = [-79, -80, 95, 74, -99, 14];
    const root = newtonRoot(periodic(values), 0.1);
    assert.ok(root !== null && Math.abs(root - -0.8344533207273395) < 1e-7);
    assert.equal(newtonRoot(aboveMinusOne(periodic(values)), 0.1), null);
  });

  it("is null when it cannot evaluate or does not settle", () => {
    assert.equal(newtonRoot(periodic([100, 200, 300]), 0.1), null);
    assert.equal(
      newtonRoot(() => null, 0.1),
      null,
    );
    assert.equal(
      newtonRoot(() => ({ value: 1, slope: 1e-300 }), 0.1),
      null,
    );
    assert.equal(
      newtonRoot(() => ({ value: 1, slope: 0 }), 0.1),
      null,
    );
  });
});

describe("polishedRoot", () => {
  it("carries Excel's stopping point to the exact root", () => {
    assert.equal(polishedRoot(periodic([-1000, 1100]), 0.09999999403953552), 0.1);
    assert.equal(polishedRoot(periodic([-2, 1]), -0.5000000074505806), -0.5);
  });

  it("brings a double root closer than Excel's stopping point", () => {
    const polished = polishedRoot(periodic([1, -2, 1]), 1.091399510766422e-7);
    assert.ok(Math.abs(polished) < 1.091399510766422e-7 / 2);
  });

  it("keeps the start where a step would not lower the value, or the series cannot be evaluated", () => {
    assert.equal(
      polishedRoot(() => null, 0.3),
      0.3,
    );
    assert.equal(
      polishedRoot(() => ({ value: 0, slope: 1 }), 0.3),
      0.3,
    );
    assert.equal(
      polishedRoot((rate) => ({ value: rate, slope: -1 }), 5),
      5,
    );
    assert.equal(
      polishedRoot(() => ({ value: 1, slope: 0.1 }), 0.3),
      0.3,
    );
  });
});

describe("isRoot and firstRoot", () => {
  const values = [-1000, 1100];
  it("isRoot takes a rate whose value is small beside its terms, above -1", () => {
    assert.equal(isRoot(periodic(values), terms(values), 0.1), true);
    assert.equal(isRoot(periodic(values), terms(values), 0.2), false);
    assert.equal(isRoot(periodic([0, 1]), terms([0, 1]), 1e12), false);
    assert.equal(
      isRoot(
        (rate) => ({ value: rate, slope: 1 }),
        () => Number.POSITIVE_INFINITY,
        0.1,
      ),
      false,
    );
    assert.equal(
      isRoot(
        () => ({ value: 0, slope: 1 }),
        () => 1,
        -1,
      ),
      false,
    );
    assert.equal(
      isRoot(
        () => null,
        () => 1,
        0.1,
      ),
      false,
    );
  });

  it("firstRoot polishes each candidate in turn and answers the first that is a root", () => {
    const series = periodic(values);
    const nearTenth = (rate: number | null): boolean => rate !== null && Math.abs(rate - 0.1) < 1e-15;
    assert.ok(nearTenth(firstRoot(series, terms(values), [() => null, () => 0.0999999])));
    assert.ok(nearTenth(firstRoot(series, terms(values), [() => 5e9, () => 0.0999999])));
    assert.equal(firstRoot(series, terms(values), [() => null]), null);
    assert.equal(firstRoot(series, terms(values), []), null);
  });
});
