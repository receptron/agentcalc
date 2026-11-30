// Excel's compatibility statistical functions (#326), each against its replacement.
// The generated check: for random arguments, each compatibility name answers what its replacement
// answers with the cumulative flag or tails it stands for. Rerun with COMPATSTAT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tdistFunctionFor, withFlag } from "../../src/engine/functions/compat-statistics-math.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

describe("withFlag and tdistFunctionFor", () => {
  it("write the flag in at its place", () => {
    assert.deepEqual(withFlag(["2", "8", "10", "1", "3"], 3, "TRUE"), ["2", "8", "10", "TRUE", "1", "3"]);
    assert.deepEqual(withFlag(["1"], 1, "TRUE"), ["1", "TRUE"]);
  });

  it("choose the tail for 1 or 2, truncated, and nothing else", () => {
    assert.equal(tdistFunctionFor(1), "T.DIST.RT");
    assert.equal(tdistFunctionFor(2.9), "T.DIST.2T");
    assert.equal(tdistFunctionFor(3), null);
    assert.equal(tdistFunctionFor(0), null);
  });
});

describe("compatibility names", () => {
  it("answer Microsoft's examples", () => {
    const close = (formula: string, expected: number): void => assert.ok(Math.abs(Number(formulaValue(formula)) - expected) < 1e-6, formula);
    close("=NORMDIST(42,40,1.5,TRUE)", 0.9087888);
    close("=NORMSDIST(1.333333)", 0.908788726);
    close("=TDIST(1.959999998,60,2)", 0.05464493);
    close("=TINV(0.546449,60)", 0.606533);
    close("=LOGNORMDIST(4,3.5,1.2)", 0.0390836);
    close("=BETADIST(2,8,10,1,3)", 0.6854706);
    close("=NEGBINOMDIST(10,5,0.25)", 0.0550487);
    close("=HYPGEOMDIST(1,4,8,20)", 0.3632611);
    close("=CONFIDENCE(0.05,2.5,50)", 0.692951912);
    close("=COVAR({3,2,4,5,6},{9,7,12,15,17})", 5.2);
  });

  it("make TDIST #NUM! for x below 0 or tails other than 1 or 2", () => {
    assert.equal(formulaValue("=TDIST(-1,10,2)"), "#NUM!");
    assert.equal(formulaValue("=TDIST(1,10,3)"), "#NUM!");
    assert.equal(formulaValue('=TDIST("a",10,2)'), "#VALUE!");
    assert.equal(formulaValue('=TDIST(-1,"a",2)'), "#VALUE!");
    assert.equal(formulaValue('=TDIST(1,10,"a")'), "#VALUE!");
  });
});

const baseSeed = Number(process.env.COMPATSTAT_SEED ?? Date.now() % 1_000_000);

describe(`against the replacements (seed ${baseSeed})`, () => {
  it("answer the same", () => {
    const random = seededRandom(baseSeed);
    const r = (scale: number): string => (random() * scale).toFixed(4);
    Array.from({ length: 100 }).forEach(() => {
      const [x, mean, sd, p] = [r(10), r(10), (0.1 + random() * 3).toFixed(4), (0.01 + random() * 0.98).toFixed(4)];
      const df = 1 + Math.floor(random() * 30);
      const pairs: [string, string][] = [
        [`=NORMDIST(${x},${mean},${sd},FALSE)`, `=NORM.DIST(${x},${mean},${sd},FALSE)`],
        [`=NORMSDIST(${x})`, `=NORM.S.DIST(${x},TRUE)`],
        [`=LOGNORMDIST(${x},${mean},${sd})`, `=LOGNORM.DIST(${x},${mean},${sd},TRUE)`],
        [`=TDIST(${x},${df},2)`, `=T.DIST.2T(${x},${df})`],
        [`=TDIST(${x},${df},1)`, `=T.DIST.RT(${x},${df})`],
        [`=TINV(${p},${df})`, `=T.INV.2T(${p},${df})`],
      ];
      pairs.forEach(([compat, current]) => assert.equal(formulaValue(compat), formulaValue(current), `seed ${baseSeed}: ${compat}`));
    });
  });
});
