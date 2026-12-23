/** The centred sums of products carry each rounding error beside the running sum, so a small product that follows a
 *  large one is kept: CORREL, SLOPE and COVARIANCE.S of data whose large products cancel answer the small ones. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compensatedDot } from "../../src/engine/functions/compensatedDot.ts";
import { exactDot } from "../../src/engine/functions/exact-residual-math.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const UNIT_ROUNDOFF = 2 ** -53;
const TRIALS = 3000;

/** γₙ = n·u / (1 − n·u), the bound on n roundings in a row. */
const gamma = (n: number): number => (n * UNIT_ROUNDOFF) / (1 - n * UNIT_ROUNDOFF);

/** Dot2's bound (Ogita, Rump and Oishi) against the exact sum, plus the exact sum's own rounding. */
const dot2Allowance = (u: readonly number[], v: readonly number[], exact: number): number =>
  2 * UNIT_ROUNDOFF * Math.abs(exact) + gamma(u.length) ** 2 * u.reduce((sum, entry, at) => sum + Math.abs(entry * (v[at] ?? 0)), 0);

/** Two large pairs whose products cancel, and many small ones around them. */
function cancellingPairs(random: Random): [number[], number[]] {
  const length = 4 + Math.floor(random() * 60);
  const big = 2 ** Math.floor(random() * 60 - 30);
  const tiny = big * 2 ** -(10 + Math.floor(random() * 30));
  const u = Array.from({ length }, () => tiny * (random() - 0.5));
  const v = Array.from({ length }, () => tiny * (random() - 0.5));
  [u[0], v[0], u[length - 1], v[length - 1]] = [big, big, big, -big];
  return [u, v];
}

/** Entries spread over a wide range of powers of two, inside Dekker's. */
function widePairs(random: Random): [number[], number[]] {
  const length = 2 + Math.floor(random() * 30);
  const entry = (): number => (random() - 0.5) * 2 ** Math.floor(random() * 200 - 100);
  return [Array.from({ length }, entry), Array.from({ length }, entry)];
}

/** Entries of ordinary size, zeros, and ones past Dekker's range at both ends whose products and sums stay finite. */
function farPairs(random: Random): [number[], number[]] {
  const length = 2 + Math.floor(random() * 30);
  const power = (): number => {
    const pick = random();
    if (pick < 0.25) return Math.floor(-600 + random() * 200);
    if (pick < 0.5) return Math.floor(480 + random() * 20);
    return Math.floor(random() * 120 - 60);
  };
  const entry = (): number => (random() < 0.1 ? 0 : (random() - 0.5) * 2 ** power());
  return [Array.from({ length }, entry), Array.from({ length }, entry)];
}

/** Far pairs with two products that cancel but for h², x·x − (x + h)(x − h), hidden among them. */
function cancellingFarPairs(random: Random): [number[], number[]] {
  const [u, v] = farPairs(random);
  const x = (1 + random()) * 2 ** (random() < 0.5 ? Math.floor(-560 + random() * 80) : Math.floor(470 + random() * 30));
  const h = x * 2 ** -Math.floor(20 + random() * 40);
  return [
    [...u, x, -(x + h)],
    [...v, x, x - h],
  ];
}

describe("compensatedDot", () => {
  const seed = Number(process.env["COMPENSATED_DOT_SEED"] ?? Math.floor(Math.random() * 1e6));
  it(`stays within Dot2's bound of the exact sum (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const [u, v] = trial % 2 === 0 ? cancellingPairs(random) : widePairs(random);
      const exact = exactDot(u, v);
      assert.ok(Math.abs(compensatedDot(u, v) - exact) <= dot2Allowance(u, v, exact), `seed ${seed}: ${JSON.stringify([u, v])}`);
    });
  });

  it(`stays within Dot2's bound, and a rounding on the smallest grid per product, beside entries past Dekker's range (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }).forEach((_, trial) => {
      const [u, v] = trial % 2 === 0 ? farPairs(random) : cancellingFarPairs(random);
      const exact = exactDot(u, v);
      const allowance = dot2Allowance(u, v, exact) + u.length * Number.MIN_VALUE;
      assert.ok(Math.abs(compensatedDot(u, v) - exact) <= allowance, `seed ${seed}: ${JSON.stringify([u, v])}`);
    });
  });

  it("keeps the small products after a large running sum, which the sum in order loses", () => {
    const u = [1, ...Array.from({ length: 20 }, () => 2 ** -27), 1];
    const v = [1, ...Array.from({ length: 20 }, () => 2 ** -27), -1];
    assert.equal(compensatedDot(u, v), 20 * 2 ** -54);
    assert.equal(
      u.reduce((sum, entry, at) => sum + entry * (v[at] ?? 0), 0),
      0,
    );
  });

  it("groups each step's two errors before adding them to the carry, as Dot2 does", () => {
    const u = [1, 2 ** -54, 1.05, -1];
    const v = [1, 1, -1.95 * 2 ** -54, 1];
    assert.equal(compensatedDot(u, v), exactDot(u, v));
  });
});

describe("compensatedDot beside entries past Dekker's range", () => {
  it("keeps every other product's compensation beside an entry past Dekker's range, at either end and in either operand", () => {
    const smallLost = [1, 2 ** -54, -1, 0];
    const outside = [1, 1, 1, 0];
    [2 ** -600, 2 ** 600].forEach((far) => {
      assert.equal(compensatedDot(smallLost, [...outside.slice(0, 3), far]), 2 ** -54, `${far} in v`);
      assert.equal(compensatedDot([...outside.slice(0, 3), far], smallLost), 2 ** -54, `${far} in u`);
    });
    assert.equal(compensatedDot([1, 2 ** -54, -1, 2 ** -600], [1, 1, 1, 2 ** 546]), 2 ** -53, "a far pair whose product is ordinary");
  });

  it("carries a far product's error where it lies on the grid, and adds it once rounded where it does not", () => {
    const big = 2 ** 500 * (1 + 2 ** -30);
    assert.equal(compensatedDot([big, -(2 ** 1000)], [big, 1]), exactDot([big, -(2 ** 1000)], [big, 1]));
    const a = 2 ** -499;
    const d = 2 ** -39;
    const u = Array.from({ length: 8 }, (_, at) => (at % 2 === 0 ? a * (1 + d) : -a * (1 + 2 * d)));
    const v = Array.from({ length: 8 }, (_, at) => (at % 2 === 0 ? a * (1 + d) : a));
    assert.ok(Math.abs(compensatedDot(u, v) - exactDot(u, v)) <= Number.MIN_VALUE);
  });

  it("keeps the part of a far product's error that lies on the grid when the rest falls off it", () => {
    const a = 2 ** -486 * (1 + 2 ** -27);
    const h = 2 ** -538;
    assert.equal(compensatedDot([a, -(a + h)], [a, a - h]), exactDot([a, -(a + h)], [a, a - h]));
    const rows = [
      [1, 0],
      [0, 1],
      [a, a],
      [-(a + h), a - h],
    ]
      .flatMap(([x = 0, y = 0]) => [
        [x, y],
        [-x, -y],
      ])
      .map((row) => row.map((entry) => entry * 2 ** 500));
    const data = rows.map((row, at) => (at === 0 ? [...row, `=COVARIANCE.P(A1:A${rows.length},B1:B${rows.length})`] : row));
    const covariance = new SpreadsheetEngine().calculate({ name: "S", data }).data[0]?.[2];
    assert.ok(typeof covariance === "number" && Math.abs(covariance - 2 ** -78) <= 2 ** -78, `COVARIANCE.P ${String(covariance)}`);
  });

  it("rounds a product once where it cannot be scaled back exactly, not twice", () => {
    const a = (1 + Number.EPSILON) * 2 ** -536;
    const b = (1.25 - Number.EPSILON) * 2 ** -537;
    assert.deepEqual([compensatedDot([a], [b]), exactDot([a], [b])], [3 * Number.MIN_VALUE, 3 * Number.MIN_VALUE]);
  });

  it("keeps the compensation beside a zero times the largest double, and an addition at the top of the range", () => {
    const smallLost = [1, 2 ** -54, -1, 0];
    const largest = [1, 1, 1, Number.MAX_VALUE];
    assert.equal(compensatedDot(smallLost, largest), 2 ** -54);
    assert.equal(compensatedDot(largest, smallLost), 2 ** -54);
    const p = -3 * 2 ** 970;
    assert.equal(compensatedDot([p, Number.MAX_VALUE, -Number.MAX_VALUE], [1, 1, 1]), p);
    assert.equal(compensatedDot([Number.MAX_VALUE, p, -Number.MAX_VALUE], [1, 1, 1]), p);
  });
});

describe("compensatedDot at the top of the range", () => {
  it("sums in order only where the carried total is not finite", () => {
    assert.equal(compensatedDot([2 ** 600, 3, 2 ** -600], [2 ** 400, 5, 7]), 2 ** 1000);
    assert.equal(compensatedDot([2 ** 1000, 3], [2 ** 10, 5]), 2 ** 1010);
    assert.equal(compensatedDot([2 ** 1000, 3], [2 ** 30, 5]), Number.POSITIVE_INFINITY);
    assert.ok(Number.isNaN(compensatedDot([2 ** 1000, -(2 ** 1000)], [2 ** 30, 2 ** 30])));
    assert.equal(compensatedDot([], []), 0);
    assert.equal(compensatedDot([Number.MAX_VALUE, 2 ** 969, 2 ** 969], [1, 1, 1]), Number.MAX_VALUE, "finite products, a carry that overflows");
  });
});

/** Four large values with a mean of 0, whose products add to 2 before the small pairs ±t and cancel after them: Σxy is k·t². */
const PAIRS = 20;
const TINY = 2 ** -27;
const XS = [1, -1, ...Array.from({ length: PAIRS }, (_, at) => (at % 2 === 0 ? TINY : -TINY)), -1, 1];
const YS = [1, -1, ...Array.from({ length: PAIRS }, (_, at) => (at % 2 === 0 ? TINY : -TINY)), 1, -1];

function answers(formula: string): unknown {
  const data = XS.map((x, row) => [x, YS[row] ?? 0]);
  const sheet = data.map((row, at) => (at === 0 ? [...row, `=${formula}`] : row));
  return new SpreadsheetEngine().calculate({ name: "S", data: sheet }).data[0]?.[2];
}

describe("the issue's data: large products that cancel and small ones between them", () => {
  const crossProducts = PAIRS * TINY * TINY;
  it("answers COVARIANCE.S, SLOPE and CORREL from the small products", () => {
    assert.equal(answers(`COVARIANCE.S(A1:A${XS.length},B1:B${XS.length})`), crossProducts / (XS.length - 1));
    assert.equal(answers(`SLOPE(B1:B${XS.length},A1:A${XS.length})`), crossProducts / (4 + crossProducts));
    const correl = answers(`CORREL(A1:A${XS.length},B1:B${XS.length})`);
    assert.ok(typeof correl === "number" && correl > 0, `CORREL ${String(correl)}`);
  });
});

describe("an exactly dependent table with a far pair among ordinary entries", () => {
  it("leaves MAHALANOBIS's centred columns cancelling, so it answers #NUM! for the singular covariance", () => {
    const far = 2 ** -500;
    const ordinary = 123456789;
    const column = [0, ...Array.from({ length: 24 }, (_, at) => (at % 2 === 0 ? ordinary : -ordinary)), far, -far];
    const end = column.length;
    const data = column.map((x, row) => (row === 0 ? [x, 3 * x, `=MAHALANOBIS(A1:B${end},A1:B${end})`] : [x, 3 * x]));
    assert.equal(new SpreadsheetEngine().calculate({ name: "S", data }).data[0]?.[2], "#NUM!");
  });
});
