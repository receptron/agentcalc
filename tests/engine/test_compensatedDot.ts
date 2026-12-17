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

  it("checks each operand of each pair against both ends of the range", () => {
    const smallLost = [1, 2 ** -54, -1, 0];
    const outside = [1, 1, 1, 0];
    [2 ** -600, 2 ** 600].forEach((far) => {
      assert.equal(compensatedDot(smallLost, [...outside.slice(0, 3), far]), 0, `${far} in v`);
      assert.equal(compensatedDot([...outside.slice(0, 3), far], smallLost), 0, `${far} in u`);
    });
    assert.equal(compensatedDot(smallLost, outside), 2 ** -54, "0 is in range");
    assert.equal(compensatedDot([1, 2 ** -54, -1, 2 ** -490], [1, 1, 1, 1]), 2 ** -490, "2⁻⁴⁹⁰ is below the range");
    assert.equal(compensatedDot([1, 2 ** -54, -1, 2 ** -470], [1, 1, 1, 1]), 2 ** -54 + 2 ** -470, "2⁻⁴⁷⁰ is within it");
  });

  it("sums in order where the products' errors would leave the grid of the smallest doubles", () => {
    const a = 2 ** -499;
    const d = 2 ** -39;
    const u = Array.from({ length: 8 }, (_, at) => (at % 2 === 0 ? a * (1 + d) : -a * (1 + 2 * d)));
    const v = Array.from({ length: 8 }, (_, at) => (at % 2 === 0 ? a * (1 + d) : a));
    assert.equal(
      compensatedDot(u, v),
      u.reduce((sum, entry, at) => sum + entry * (v[at] ?? 0), 0),
    );
  });

  it("sums in order, as before, where an entry is past Dekker's range", () => {
    const u = [2 ** 600, 3, 2 ** -600];
    const v = [2 ** 400, 5, 7];
    assert.equal(compensatedDot(u, v), 2 ** 600 * 2 ** 400 + 15 + 7 * 2 ** -600);
    assert.equal(compensatedDot([2 ** 1000, 3], [2 ** 10, 5]), 2 ** 1010);
    assert.equal(compensatedDot([], []), 0);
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
