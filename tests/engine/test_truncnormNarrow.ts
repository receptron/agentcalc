// truncnorm where Φ(b) − Φ(a) cancels: a narrow interval, a narrow part of a wide one, a far tail, an interval across 0
// (#336). Checked against mpmath (tests/tools/generate_truncnorm_narrow_reference.py), and for order across every switch
// of route.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalCdf } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { truncnorm } from "../../src/engine/functions/truncnorm-family.ts";
import { polishedTruncnormQuantile } from "../../src/engine/functions/truncnorm-quantile-math.ts";
import { hasFiniteTruncnormPeak } from "../../src/engine/functions/truncnorm-fit-limit-math.ts";
import {
  cumulativeHazard,
  halfMassAtMiddlePer,
  halfMassPer,
  tailMassPer,
  normalHazard,
  tailRatio,
  truncatedNormalLogCdf,
  truncatedNormalLogCdfAtMiddle,
  truncatedNormalTails,
  truncatedNormalTailsAtMiddle,
} from "../../src/engine/functions/truncnorm-mass-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const UNIT = 2 ** -52;
// Measured worst against mpmath: a few units for the CDF and SF, one for the quantile (in units of y or of the width).
const TAIL_UNITS = 8;
const QUANTILE_UNITS = 2;
// The density comes back through its log, whose own rounding is a unit of |ln pdf|.
const DENSITY_UNITS = 8;
// The climb stops near the peak, not on it, and the shallowest peak is flat: its scale agrees with mpmath's to this share.
const FIT_SCALE_SHARE = 1e-3;
const SWEEP = 200;
const GRID = 400;
const HALF = 0.5;
// The hazard switches from φ/Q to the continued fraction here.
const FRACTION_FROM = 3;

interface Row {
  y: number;
  a: number;
  b: number;
  logMass: number;
  pdf: number;
  cdf: number;
  sf: number;
  ppf: [number, number][];
}
interface ExtremeRow {
  kind: string;
  x: number;
  a: number;
  b: number;
  value: number;
}
interface FitRow {
  sample: number[];
  finite: boolean;
  eta2?: number;
}
interface QuantileRow {
  q: number;
  a: number;
  b: number;
  ppf: number;
}

const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/truncnorm-narrow-reference.json", import.meta.url), "utf8"));
const listOf = (key: string): unknown[] => {
  const rows: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined;
  return Array.isArray(rows) ? rows : [];
};
const hasNumbers = (value: unknown, keys: string[]): boolean =>
  typeof value === "object" && value !== null && keys.every((key) => typeof Reflect.get(value, key) === "number");
const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && hasNumbers(value, ["y", "a", "b", "pdf", "cdf", "sf"]) && Array.isArray(Reflect.get(value, "ppf"));
const isQuantileRow = (value: unknown): value is QuantileRow => hasNumbers(value, ["q", "a", "b", "ppf"]);
const isExtremeRow = (value: unknown): value is ExtremeRow =>
  hasNumbers(value, ["x", "a", "b", "value"]) && typeof Reflect.get(Object(value), "kind") === "string";
const isFitRow = (value: unknown): value is FitRow =>
  typeof value === "object" && value !== null && Array.isArray(Reflect.get(value, "sample")) && typeof Reflect.get(value, "finite") === "boolean";
const EXAMPLES = listOf("examples").filter(isRow);
const ROWS = [...EXAMPLES, ...listOf("drawn").filter(isRow)];
const QUANTILES = listOf("quantiles").filter(isQuantileRow);
const EXTREMES = listOf("extremes").filter(isExtremeRow);
const FITS = listOf("fits").filter(isFitRow);
const HELD_FITS = listOf("heldFits").filter((row): row is FitRow & { held: number } => isFitRow(row) && hasNumbers(row, ["held"]));
const LOG_CDFS = listOf("logCdfs").filter((row): row is { x: number; a: number; b: number; value: number } => hasNumbers(row, ["x", "a", "b", "value"]));
const TAIL_PARTS = listOf("tailParts").filter((row): row is { x: number; y: number; value: number } => hasNumbers(row, ["x", "y", "value"]));

const unitsOff = (found: number, expected: number): number => Math.abs(found - expected) / (Math.abs(expected) * UNIT);
const label = ({ y, a, b }: Row): string => JSON.stringify([y, a, b]);

/** DIST's truncnorm `kind` at x on [a, b], all given as cells so that no literal is cut to 15 digits. */
const viaDist = (kind: string, x: number, a: number, b: number): unknown => spilledBeside(`=DIST("truncnorm",A1,A2:A3,"${kind}")`, [[x], [a], [b]]).flat()[0];

/** `count` consecutive doubles up from x. */
const doublesFrom = (x: number, count: number): number[] =>
  Array.from({ length: count }).reduce<number[]>((list) => [...list, nextAfter(list.at(-1) ?? x, Number.POSITIVE_INFINITY)], [x]);

/** The largest step against the direction, in units of the value stepped from. */
const worstReversal = (values: number[], rising: boolean): number =>
  values.reduce((worst, value, index) => {
    const previous = values[index - 1] ?? value;
    const back = rising ? previous - value : value - previous;
    return back > 0 ? Math.max(worst, back / (Math.abs(previous) * UNIT)) : worst;
  }, 0);
/** Whether every value is finite and none steps against the direction by more than its own rounding, TAIL_UNITS of a unit. */
const isMonotone = (values: number[], rising: boolean): boolean => values.every(Number.isFinite) && worstReversal(values, rising) <= TAIL_UNITS;

/** The quarters where the target changes form, and q inside one form where adjacent q share a target or nearly do. */
const QUARTERS = [0.25, 0.75, 0.31, 0.765, 0.81];
/** Intervals across 0 whose quantile switches its target's form at the quarters, some where adjacent q share a target,
 *  one with a root near 0, and a flat one. */
const QUARTER_INTERVALS = [
  [-0.3, 1],
  [-0.3, 1.5],
  [-1.3, 0.1],
  [-0.1, 0.3],
  [-1, 2],
  [-3, 0.5],
  [-(2 ** -30), 3 * 2 ** -30],
  [-(2 ** -64), 2 ** -64 + 2 ** -116],
];
/** A step's lower double and its interval: on [0, 1], the whole line, across 0 below it, a far mirror, a narrow half with
 *  a subnormal end, a flat interval, and beside a huge end. */
const MIDDLE_STEPS = [
  [0.34, 0, 1],
  [0.75, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
  [-0.5, -1, 2],
  [-38, -40, 0.1],
  [Number.MIN_VALUE, 0, 2 ** -60],
  [0, -(2 ** -60), Number.MIN_VALUE],
  [0, 0, 2 * Number.MIN_VALUE],
  [-(2 ** -8), -(2 ** -8), 1],
  [1e9, 1e9, 1e60],
];

/** The y in [a, b] where Q(y)/Q(a) crosses ½, the share's switch from the hazard integral to 1 − ratio, for a ≥ 0. */
function ratioSwitch(a: number, b: number): number {
  const state = { low: a, high: b };
  Array.from({ length: SWEEP }).forEach(() => {
    const middle = state.low + (state.high - state.low) / 2;
    if (tailRatio(a, middle) > HALF) state.low = middle;
    else state.high = middle;
  });
  return state.low;
}

describe("truncnorm on narrow and far intervals against mpmath (#336)", () => {
  it("has the CDF and SF within a few units of mpmath at #336's examples and generated intervals", () => {
    assert.ok(ROWS.length > 0);
    ROWS.forEach((row) => {
      const { cdf, sf } = truncatedNormalTails(row.y, row.a, row.b);
      assert.ok(unitsOff(cdf, row.cdf) <= TAIL_UNITS, `cdf ${label(row)}: ${cdf} against ${row.cdf}`);
      assert.ok(unitsOff(sf, row.sf) <= TAIL_UNITS, `sf ${label(row)}: ${sf} against ${row.sf}`);
    });
  });

  it("has the density within its log's rounding of mpmath", () => {
    ROWS.forEach((row) => {
      const density = Math.exp(truncnorm.logDensity(row.y, [row.a, row.b]));
      assert.ok(unitsOff(density, row.pdf) <= DENSITY_UNITS + Math.abs(Math.log(row.pdf)), `pdf ${label(row)}: ${density} against ${row.pdf}`);
    });
  });

  it("has the quantile within a unit or two of y, or of the interval's width, of mpmath", () => {
    ROWS.forEach((row) => {
      row.ppf.forEach(([q, expected]) => {
        const found = truncnorm.ppf(q, [row.a, row.b]);
        const unit = Math.max(Math.abs(expected), row.b - row.a) * UNIT;
        assert.ok(Math.abs(found - expected) <= QUANTILE_UNITS * unit, `ppf ${q} on ${label(row)}: ${found} against ${expected}`);
      });
    });
  });

  it("answers #336's examples through DIST as mpmath has them", () => {
    EXAMPLES.forEach((row) => {
      const [cdf, sf] = ["cdf", "sf"].map((kind) => viaDist(kind, row.y, row.a, row.b));
      assert.ok(typeof cdf === "number" && unitsOff(cdf, row.cdf) <= TAIL_UNITS, `cdf ${label(row)}: ${String(cdf)}`);
      assert.ok(typeof sf === "number" && unitsOff(sf, row.sf) <= TAIL_UNITS, `sf ${label(row)}: ${String(sf)}`);
    });
  });

  it("answers the quantile at a support's end as mpmath does, the last q below 1 and a root within a unit of a", () => {
    assert.ok(QUANTILES.length > 0);
    QUANTILES.forEach(({ q, a, b, ppf }) => assert.equal(viaDist("ppf", q, a, b), ppf, JSON.stringify([q, a, b])));
  });
});

describe("truncnorm's order across its routes (#336)", () => {
  it("has a CDF that never falls and an SF that never rises over consecutive doubles at each example and around the share's switch", () => {
    ROWS.forEach((row) => {
      const starts = [row.y, ...(row.a >= 0 ? [ratioSwitch(row.a, row.b)] : [])];
      starts
        .map((start) => doublesFrom(start, SWEEP).filter((y) => y <= row.b))
        .forEach((ys) => {
          const tails = ys.map((y) => truncatedNormalTails(y, row.a, row.b));
          assert.ok(
            isMonotone(
              tails.map(({ cdf }) => cdf),
              true,
            ),
            `cdf ${label(row)}`,
          );
          assert.ok(
            isMonotone(
              tails.map(({ sf }) => sf),
              false,
            ),
            `sf ${label(row)}`,
          );
        });
    });
  });

  it("has a quantile that never falls over a grid of q, across 0 and at either side", () => {
    ROWS.forEach((row) => {
      const ys = Array.from({ length: GRID }, (_, index) => truncnorm.ppf((index + HALF) / GRID, [row.a, row.b]));
      assert.ok(isMonotone(ys, true), `ppf ${label(row)}`);
    });
  });
});

describe("truncnorm's order at its switches and within a step (#336)", () => {
  it("has a quantile that never falls across adjacent q at its target's quarter switches, nor on a flat interval", () => {
    QUARTER_INTERVALS.forEach(([a, b]) =>
      QUARTERS.forEach((quarter) => {
        const qs = [nextAfter(quarter, 0), quarter, nextAfter(quarter, 1)];
        [qs.map((q) => polishedTruncnormQuantile(Number.NaN, q, a, b)), qs.map((q) => truncnorm.ppf(q, [a, b]))].forEach((ys) =>
          assert.ok(
            ys.every((y, index) => index === 0 || y >= (ys[index - 1] ?? y)),
            `${JSON.stringify([quarter, a, b])}: ${ys.join(", ")}`,
          ),
        );
      }),
    );
  });

  it("keeps the CDF and SF at a step's middle between their values at its ends, on every route", () => {
    MIDDLE_STEPS.forEach(([low, a, b]) => {
      const high = nextAfter(low, Number.POSITIVE_INFINITY);
      const [atLow, middle, atHigh] = [truncatedNormalTails(low, a, b), truncatedNormalTailsAtMiddle(low, high, a, b), truncatedNormalTails(high, a, b)];
      const where = `${JSON.stringify([low, a, b])}: ${JSON.stringify([atLow, middle, atHigh])}`;
      assert.ok(middle.cdf >= atLow.cdf && middle.cdf <= atHigh.cdf, where);
      assert.ok(middle.sf <= atLow.sf && middle.sf >= atHigh.sf, where);
    });
  });

  it("keeps the mass from 0 at a step's middle between its values at the ends, a subnormal step included", () => {
    [0.34, -0.34, 3, Number.MIN_VALUE, -Number.MIN_VALUE, 2 ** -61].forEach((low) => {
      const high = nextAfter(low, Number.POSITIVE_INFINITY);
      const signed = (y: number, unit: number): number => (y < 0 ? -halfMassPer(-y, unit) : halfMassPer(y, unit));
      [1, 2 ** -60].forEach((unit) => {
        const middle = halfMassAtMiddlePer(low, high, unit);
        assert.ok(middle >= signed(low, unit) && middle <= signed(high, unit), `${low} per ${unit}: ${middle}`);
      });
    });
  });
});

describe("truncnorm's CDF as its interval widens (#336)", () => {
  it("has a CDF at a fixed y that never rises as a falls, nor as b rises, at the narrow examples", () => {
    EXAMPLES.forEach((row) => {
      const lowerEnds = doublesFrom(row.a, SWEEP)
        .filter((a) => a < row.y)
        .reverse();
      const upperEnds = doublesFrom(row.b, SWEEP);
      assert.ok(
        isMonotone(
          lowerEnds.map((a) => truncatedNormalTails(row.y, a, row.b).cdf),
          true,
        ),
        `a ${label(row)}`,
      );
      assert.ok(
        isMonotone(
          upperEnds.map((b) => truncatedNormalTails(row.y, row.a, b).cdf),
          false,
        ),
        `b ${label(row)}`,
      );
    });
  });
});

describe("the hazard and its integral", () => {
  it("never falls over consecutive doubles across the switch to the continued fraction", () => {
    const start = Array.from({ length: SWEEP }).reduce<number>((x) => nextAfter(x, 0), FRACTION_FROM);
    assert.ok(isMonotone(doublesFrom(start, 2 * SWEEP).map(normalHazard), true));
  });

  it("integrates to 0 on an empty interval, to λ(0)·d on a subnormal d, and to ln(Q(0)/Q(1)) on [0, 1]", () => {
    assert.equal(cumulativeHazard(1, 1), 0);
    assert.equal(cumulativeHazard(0, Number.MIN_VALUE), Number.MIN_VALUE);
    assert.ok(tailMassPer(38, 38 + 2 ** -47, 2 ** -47) > 0);
    assert.equal(tailMassPer(0, 1, 3e-309), halfMassPer(1, 3e-309));
    assert.ok(unitsOff(cumulativeHazard(0, 1), Math.log(HALF / normalCdf(-1))) <= TAIL_UNITS);
  });

  it("answers 0 and 1 outside the interval", () => {
    assert.deepEqual(truncatedNormalTails(-1, 0, 1), { cdf: 0, sf: 1 });
    assert.deepEqual(truncatedNormalTails(2, 0, 1), { cdf: 1, sf: 0 });
  });
});

/** Whether found is within `units` of expected, or a subnormal step of it where expected is that small. */
const isWithinUnits = (found: unknown, expected: number, units: number): boolean =>
  typeof found === "number" && Math.abs(found - expected) <= Math.max(units * UNIT * Math.abs(expected), Number.MIN_VALUE);
const unitsFor = ({ kind, value }: ExtremeRow): number =>
  kind === "ppf" ? QUANTILE_UNITS : kind === "pdf" ? DENSITY_UNITS + Math.abs(Math.log(value)) : TAIL_UNITS;
// Within this many units of an end, or on an interval this few units wide, the doubles decide the root, not the
// measure's last digits: the measure moves by orders from one double to the next.
const FEW_UNITS = 8;
const isWithinFewUnits = (x: number, end: number): boolean => Math.abs(x - end) <= FEW_UNITS * UNIT * Math.abs(end);
const isPinned = ({ kind, a, b, value }: ExtremeRow): boolean =>
  kind === "ppf" && ([a, b].some((end) => end !== 0 && isWithinFewUnits(value, end)) || isWithinFewUnits(a, b) || b - a <= FEW_UNITS * Number.MIN_VALUE);
const extremeLabel = ({ kind, x, a, b }: ExtremeRow): string => JSON.stringify([kind, x, a, b]);

describe("truncnorm at the doubles' extremes", () => {
  it("answers through DIST as mpmath does: roots beside huge ends, densities past exp's range, subnormal tails and widths", () => {
    assert.ok(EXTREMES.length > 0);
    EXTREMES.forEach((row) => {
      const found = viaDist(row.kind, row.x, row.a, row.b);
      assert.ok(isWithinUnits(found, row.value, unitsFor(row)), `${extremeLabel(row)}: ${String(found)} against ${row.value}`);
    });
  });

  it("has a far part's mass over its interval's unit within a few units of mpmath, or a subnormal", () => {
    assert.ok(TAIL_PARTS.length > 0);
    TAIL_PARTS.forEach(({ x, y, value }) => {
      const found = tailMassPer(x, y, Math.min(1, y - x));
      assert.ok(isWithinUnits(found, value, TAIL_UNITS), `${JSON.stringify([x, y])}: ${found} against ${value}`);
    });
  });

  it("answers the CDF and SF rows from the mass module itself as through DIST", () => {
    EXTREMES.filter(({ kind }) => kind === "cdf" || kind === "sf").forEach((row) => {
      const tails = truncatedNormalTails(row.x, row.a, row.b);
      const found = row.kind === "cdf" ? tails.cdf : tails.sf;
      assert.ok(isWithinUnits(found, row.value, TAIL_UNITS), `${extremeLabel(row)}: ${found} against ${row.value}`);
    });
  });

  it("answers the double nearer the root where the doubles decide it: beside a huge end, or a few units wide", () => {
    const pinned = EXTREMES.filter(isPinned);
    assert.ok(pinned.length > 0);
    pinned.forEach((row) => assert.equal(viaDist("ppf", row.x, row.a, row.b), row.value, extremeLabel(row)));
  });

  it("answers the same quantile from an end, from no start, and from DIST's seed", () => {
    EXTREMES.filter(({ kind }) => kind === "ppf").forEach((row) => {
      const seeded = viaDist("ppf", row.x, row.a, row.b);
      [row.a, row.b, Number.NaN].forEach((start) =>
        assert.equal(polishedTruncnormQuantile(start, row.x, row.a, row.b), seeded, `from ${start}: ${extremeLabel(row)}`),
      );
    });
  });

  it("answers the normal's quantile on an unbounded support, as on a vast finite one", () => {
    const vast = EXTREMES.find(({ kind, x, b }) => kind === "ppf" && x === 0.1 && b === 1e200);
    assert.ok(vast !== undefined);
    const unbounded = truncnorm.ppf(0.1, [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]);
    assert.ok(isWithinUnits(unbounded, vast.value, QUANTILE_UNITS), String(unbounded));
    assert.ok(isWithinUnits(-truncnorm.ppf(0.9, [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]), unbounded, QUANTILE_UNITS));
  });

  it("keeps the CDF and SF within [0, 1] over consecutive doubles at either end of each interval", () => {
    const intervals = [{ a: 0.219, b: 2.219 }, ...EXAMPLES];
    intervals.forEach(({ a, b }) => {
      const upperEnd = Array.from({ length: SWEEP }).reduce<number>((y) => nextAfter(y, a), b);
      [...doublesFrom(a, SWEEP), ...doublesFrom(upperEnd, SWEEP).filter((y) => y <= b)].forEach((y) => {
        const { cdf, sf } = truncatedNormalTails(y, a, b);
        assert.ok(cdf >= 0 && cdf <= 1 && sf >= 0 && sf <= 1, `${JSON.stringify([y, a, b])}: ${cdf}, ${sf}`);
      });
    });
  });
});

/** Intervals whose lower end is far enough out that a subnormal q is solved in logs. */
const LOG_TAILS = [
  { a: -40, b: 0.1 },
  { a: -100, b: -1 },
  { a: -38.5, b: 38.5 },
  { a: -100, b: 0.4 },
  { a: -200, b: 13 / 300 },
];
// Lower ends above -1, where a subnormal q's quantile is a step from the end.
const LINEAR_TAILS = [
  { a: 0, b: 1 },
  { a: 0, b: 0.77 },
  { a: -3e-308, b: 10 },
  { a: -Number.MIN_VALUE, b: 10 },
  { a: 3 * Number.MIN_VALUE, b: 2 },
  { a: 0.5, b: 2 },
  { a: -2.7887165234382213e-308, b: 8.03 },
];
// Doubles below the y where the CDF crosses 2^-960 at which the switch sweep starts.
const SWITCH_SPAN = 20;

describe("truncnorm's ln CDF where the CDF is subnormal", () => {
  it("has ln CDF within a few units of mpmath's where the CDF is subnormal or below the doubles", () => {
    assert.ok(LOG_CDFS.length > 0);
    LOG_CDFS.forEach(({ x, a, b, value }) => {
      const found = truncatedNormalLogCdf(x, a, b);
      assert.ok(isWithinUnits(found, value, TAIL_UNITS), `${JSON.stringify([x, a, b])}: ${found} against ${value}`);
    });
  });

  it("answers a quantile at a subnormal q, and one just above the subnormals, as mpmath's double on either side of -1", () => {
    const rows = EXTREMES.filter(({ kind, x }) => kind === "ppf" && x < 2 ** -1000);
    assert.ok(rows.some(({ x }) => x < 2 ** -1022) && rows.some(({ x }) => x >= 2 ** -1022));
    assert.ok(rows.some(({ a }) => a <= -1) && rows.some(({ a, x }) => a > -1 && x < 2 ** -1022));
    rows.forEach((row) => assert.equal(viaDist("ppf", row.x, row.a, row.b), row.value, extremeLabel(row)));
  });

  it("has ln CDF and its middle agree with the plain logs where those are normal, and keep both branches, across the switch", () => {
    const counts = { pointNormal: 0, pointRouted: 0, middleNormal: 0, middleRouted: 0, middleInside: 0 };
    LOG_TAILS.forEach(({ a, b }) => {
      const start = Array.from({ length: SWITCH_SPAN }).reduce<number>((y) => nextAfter(y, -Infinity), truncnorm.ppf(2 ** -960, [a, b]));
      const ys = doublesFrom(start, SWEEP);
      ys.slice(1).forEach((high, at) => {
        const low = ys[at] ?? a;
        const [atLow, atHigh] = [truncatedNormalLogCdf(low, a, b), truncatedNormalLogCdf(high, a, b)];
        const middle = truncatedNormalLogCdfAtMiddle(low, high, a, b);
        assert.ok(middle >= atLow && middle <= atHigh, JSON.stringify([low, high, a, b]));
        const [{ cdf }, plainMiddle] = [truncatedNormalTails(low, a, b), truncatedNormalTailsAtMiddle(low, high, a, b).cdf];
        if (cdf >= 2 ** -960) {
          counts.pointNormal += 1;
          assert.equal(atLow, Math.log(cdf));
        } else counts.pointRouted += 1;
        if (plainMiddle >= 2 ** -960) {
          counts.middleNormal += 1;
          assert.equal(middle, Math.log(plainMiddle));
        } else {
          counts.middleRouted += 1;
          if (middle > atLow && middle < atHigh) counts.middleInside += 1;
        }
      });
    });
    assert.ok(
      Object.values(counts).every((count) => count > 0),
      JSON.stringify(counts),
    );
  });

  it("answers a quantile that never falls as q rises through the subnormals and across the smallest normal", () => {
    const [step, normal] = [Number.MIN_VALUE, 2 ** -1022];
    const qs = [...Array.from({ length: SWEEP }, (_, k) => normal + (k - SWEEP / 2) * step), ...Array.from({ length: 75 }, (_, e) => 2 ** (e - 1074))];
    qs.sort((p, q) => p - q);
    [...LOG_TAILS, ...LINEAR_TAILS].forEach(({ a, b }) => {
      const ys = qs.map((q) => truncnorm.ppf(q, [a, b]));
      ys.slice(1).forEach((y, at) => assert.ok(y >= (ys[at] ?? a), JSON.stringify([qs[at + 1], a, b])));
    });
  });
});

describe("truncnorm's ln CDF outside its routes and at huge probes", () => {
  it("answers NaN for ln CDF below 2^-960 with a lower end above -1, which its routes do not cover", () => {
    assert.ok(Number.isNaN(truncatedNormalLogCdf(1e-320, 0, 1)));
    assert.ok(Number.isNaN(truncatedNormalLogCdfAtMiddle(0, Number.MIN_VALUE, 0, 1)));
    assert.equal(truncatedNormalLogCdf(0.5, 0, 1), Math.log(truncatedNormalTails(0.5, 0, 1).cdf));
  });

  it("switches ln CDF and its middle to NaN exactly where the CDF drops below 2^-960 with a lower end above -1", () => {
    const [b, low] = [2 ** -61, 2 ** -1021];
    const below = low - Number.MIN_VALUE;
    assert.equal(truncatedNormalLogCdf(low, 0, b), Math.log(2 ** -960));
    assert.ok(Number.isNaN(truncatedNormalLogCdf(below, 0, b)));
    assert.equal(truncatedNormalLogCdfAtMiddle(low, nextAfter(low, Infinity), 0, b), Math.log(2 ** -960));
    assert.ok(Number.isNaN(truncatedNormalLogCdfAtMiddle(below - Number.MIN_VALUE, below, 0, b)));
  });

  it("has ln CDF finite or -Infinity, never NaN, at huge negative probes", () => {
    [-1.5e154, -1e200, -1e308].forEach((y) => {
      const found = truncatedNormalLogCdf(y, -1e308, 1);
      assert.ok(!Number.isNaN(found) && found < 0, `${y}: ${found}`);
    });
    assert.ok(Math.abs(truncatedNormalLogCdf(-1.5e154, -1e308, 1) / -1.125e308 - 1) < 1e-12);
  });
});

/** The sample taken alternately from its first and last values, so that its extremes interleave. */
const fromBothEnds = (sample: number[]): number[] =>
  sample.map((_, index) => sample[index % 2 === 0 ? index / 2 : sample.length - 1 - (index - 1) / 2] ?? Number.NaN);

/** DIST.FIT's first answer for truncnorm on the sample: a's value, or the error. */
const fitAnswer = (sample: number[]): unknown => {
  const rows = spilledBeside(
    '=DIST.FIT(A1:A20, "truncnorm")',
    sample.map((x) => [x]),
  );
  return rows[0]?.length === 1 ? rows[0][0] : rows[0]?.[1];
};

describe("DIST.FIT's truncnorm peak at a finite scale", () => {
  it("is found where mpmath fits the exponential family with η₂ below 0, and is #NUM! elsewhere", () => {
    assert.ok(FITS.some(({ finite }) => finite) && FITS.some(({ finite }) => !finite));
    FITS.forEach(({ sample, finite }) => assert.equal(hasFiniteTruncnormPeak(sample, null), finite, sample.join(",")));
    FITS.filter(({ finite }) => !finite).forEach(({ sample }) => assert.equal(fitAnswer(sample), "#NUM!", sample.join(",")));
  });

  it("answers each finite peak whose range is a double with its cut on the smallest and largest value, at mpmath's scale", () => {
    const peaked = FITS.filter(({ finite, sample }) => finite && Number.isFinite(Math.max(...sample) - Math.min(...sample)));
    assert.ok(peaked.length > 1);
    peaked.forEach(({ sample, eta2 = Number.NaN }) => {
      const [a, b, loc = Number.NaN, scale = Number.NaN, loglik] = spilledBeside(
        '=DIST.FIT(A1:A20, "truncnorm")',
        sample.map((x) => [x]),
      ).map((row) => Number(row[1]));
      const [least, most] = [Math.min(...sample), Math.max(...sample)];
      assert.equal(a, (least - loc) / scale, sample.join(","));
      assert.equal(b, (most - loc) / scale, sample.join(","));
      assert.ok(Number.isFinite(loglik), sample.join(","));
      assert.ok(Math.abs(scale / ((most - least) / Math.sqrt(-2 * eta2)) - 1) < FIT_SCALE_SHARE, `${sample.join(",")}: ${scale}`);
    });
  });

  it("answers a fit whose gain over the uniform is far below its loglik's size, where the peak is finite", () => {
    const [shallow] = FITS;
    assert.ok(shallow !== undefined && shallow.finite);
    assert.equal(typeof fitAnswer(shallow.sample), "number", shallow.sample.join(","));
  });

  it("with loc held, near or far, is found where mpmath has the mean square about loc below the uniform's", () => {
    assert.ok(HELD_FITS.some(({ finite }) => finite) && HELD_FITS.some(({ finite }) => !finite));
    HELD_FITS.forEach(({ sample, held, finite }) => {
      [sample, [...sample].reverse(), fromBothEnds(sample)].forEach((order) =>
        assert.equal(hasFiniteTruncnormPeak(order, held), finite, `${order.join(",")} about ${held}`),
      );
      const fit = spilledBeside(
        `=DIST.FIT(A1:A20, "truncnorm", ${held})`,
        sample.map((x) => [x]),
      );
      if (!finite) assert.equal(fit.flat()[0], "#NUM!", `${sample.join(",")} about ${held}`);
    });
  });

  it("with loc held at a symmetric sample's centre, has a peak exactly where the free fit has one", () => {
    FITS.map(({ sample, finite }) => ({ sample, finite, centre: (Math.min(...sample) + Math.max(...sample)) / 2 }))
      .filter(({ sample, centre }) => sample.every((x) => sample.includes(2 * centre - x)))
      .forEach(({ sample, finite, centre }) => assert.equal(hasFiniteTruncnormPeak(sample, centre), finite, sample.join(",")));
  });
});
