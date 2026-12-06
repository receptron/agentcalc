// What a distribution answers from its arguments alone (distribution-domains.ts), checked rule by
// rule, through the engine on generated boundary arguments, and against Excel's recorded answers
// (fixtures/distribution-domains-excel.json). Generated cases print their seed; rerun one with
// DOMAINS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import {
  betaInvDomain,
  binomInvDomain,
  exponDomain,
  gammaDomain,
  hypergeomDomain,
  negbinomDomain,
  poissonDomain,
  tDistDomain,
  tInvTwoTailedDomain,
  weibullDomain,
  type DomainAnswer,
} from "../../src/engine/functions/distribution-domains.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

const INT32_MAX = 2 ** 31 - 1;
const GENERATED_CASES = 600;
const MIRROR_TOLERANCE = 1e-9;
const HALF = 0.5;
// Excel's recorded CHISQ.TEST({-1,-2},{3,-4}), the right tail of 13/3 on one degree of freedom.
const EXCEL_NEGATIVE_EXPECTED_P = 0.03737298834065147;
const EXCEL_P_TOLERANCE = 1e-12;
const coin = (random: () => number): boolean => random() < HALF;

const codeOf = (answer: DomainAnswer): string | number | undefined => (typeof answer === "object" ? (errorCodeOf(answer) ?? "?") : answer);

function valuesOf(formulas: string[]): unknown[] {
  const grid = new SpreadsheetEngine().calculate({ name: "S", data: formulas.map((v) => [{ v }]) } satisfies SheetData).data;
  return formulas.map((_, row) => cellAt(grid, row, 0));
}

describe("the domain of each distribution, rule by rule", () => {
  it("BINOM.INV and NEGBINOM.DIST take a probability strictly inside 0..1", () => {
    assert.equal(codeOf(binomInvDomain([10, 0.3, 0.5])), undefined);
    [[10, 0, 0.5], [10, 1, 0.5], [10, 0.3, 0], [10, 0.3, 1], [-1, 0.3, 0.5], [10, -0.1, 0.5], []].forEach((args) =>
      assert.equal(codeOf(binomInvDomain(args)), "#NUM!", `BINOM.INV ${args.join(",")}`),
    );
    assert.equal(codeOf(negbinomDomain([2, 10, 0.5])), undefined);
    [[2, 10, 0], [2, 10, 1], [-1, 10, 0.5], [2, 0.5, 0.5], [2, 10, 1.5], []].forEach((args) =>
      assert.equal(codeOf(negbinomDomain(args)), "#NUM!", `NEGBINOM.DIST ${args.join(",")}`),
    );
  });

  it("POISSON.DIST refuses a negative count before truncating it", () => {
    assert.equal(codeOf(poissonDomain([0.9, 5])), undefined);
    assert.equal(codeOf(poissonDomain([0, 0])), undefined);
    [
      [-1e-6, 5],
      [-1, 5],
      [2, -1e-6],
    ].forEach((args) => assert.equal(codeOf(poissonDomain(args)), "#NUM!", args.join(",")));
  });

  it("HYPGEOM.DIST: a count past the sample is 0 or 1, the int32 limit refused, the other refusals kept", () => {
    assert.equal(codeOf(hypergeomDomain([1, 4, 8, 20], false)), undefined);
    assert.equal(codeOf(hypergeomDomain([5, 4, 8, 20], false)), 0);
    assert.equal(codeOf(hypergeomDomain([5, 4, 8, 20], true)), 1);
    assert.equal(codeOf(hypergeomDomain([INT32_MAX - 1, 10, 50, 100], true)), 1);
    assert.equal(codeOf(hypergeomDomain([5, 10, 50, INT32_MAX - 1], true)), undefined);
    [
      [INT32_MAX, 10, 50, 100],
      [5, 10, 50, INT32_MAX],
      [-1, 4, 8, 20],
      [1, 25, 8, 20],
      [1, 4, 25, 20],
      [5, 10, 4, 20],
      [0, 0, 8, 20],
      [0, 4, 0, 20],
      [],
    ].forEach((args) => assert.equal(codeOf(hypergeomDomain(args, true)), "#NUM!", args.join(",")));
  });

  it("GAMMA.DIST, WEIBULL.DIST and EXPON.DIST: the density at 0 and a scaled argument that overflows", () => {
    assert.equal(codeOf(gammaDomain([0, 1, 2], false)), "#NUM!");
    assert.equal(codeOf(gammaDomain([0, 0.5, 2], false)), "#NUM!");
    assert.equal(codeOf(gammaDomain([0, 1.5, 2], false)), undefined);
    assert.equal(codeOf(gammaDomain([0, 1, 2], true)), undefined);
    assert.equal(codeOf(gammaDomain([1e300, 1, 1e-300], true)), "#NUM!");
    assert.equal(codeOf(gammaDomain([1e300, 1, 1e300], true)), undefined);
    assert.equal(codeOf(weibullDomain([0, 1, 1], false)), 0);
    assert.equal(codeOf(weibullDomain([0, 1, 1], true)), undefined);
    assert.equal(codeOf(weibullDomain([0, 2, 1], false)), undefined);
    assert.equal(codeOf(weibullDomain([1e155, 2, 1], true)), "#NUM!");
    assert.equal(codeOf(weibullDomain([1e300, 0.5, 1], true)), undefined);
    assert.equal(codeOf(exponDomain([1e300, 1e300])), "#NUM!");
    assert.equal(codeOf(exponDomain([1e300, 1e-300])), undefined);
    [[-1e-6, 1, 1], [1, 0, 1], [1, 1, 0], []].forEach((args) => {
      assert.equal(codeOf(gammaDomain(args, true)), "#NUM!", `GAMMA ${args.join(",")}`);
      assert.equal(codeOf(weibullDomain(args, true)), "#NUM!", `WEIBULL ${args.join(",")}`);
    });
    [[-1e-6, 1], [1, 0], []].forEach((args) => assert.equal(codeOf(exponDomain(args)), "#NUM!", `EXPON ${args.join(",")}`));
  });

  it("BETA.INV refuses p at either end, and bounds that are not increasing", () => {
    assert.equal(codeOf(betaInvDomain([0.5, 2, 3], [0, 1])), undefined);
    [
      [
        [1, 2, 3],
        [0, 1],
      ],
      [
        [0, 2, 3],
        [0, 1],
      ],
      [
        [0.5, 0, 3],
        [0, 1],
      ],
      [
        [0.5, 2, 3],
        [1, 1],
      ],
      [[], []],
    ].forEach(([values = [], bounds = []]) => assert.equal(codeOf(betaInvDomain(values, bounds)), "#NUM!", values.join(",")));
  });

  it("T.INV.2T takes p inside 0..2; T.DIST's density with degrees of freedom truncating to 0 is #DIV/0!", () => {
    [0.05, 1, 1.5, 1.999].forEach((p) => assert.equal(codeOf(tInvTwoTailedDomain([p, 10])), undefined, String(p)));
    [[0, 10], [2, 10], [-0.1, 10], [0.5, 0.9], []].forEach((args) => assert.equal(codeOf(tInvTwoTailedDomain(args)), "#NUM!", args.join(",")));
    assert.equal(codeOf(tDistDomain([1, 0], false)), "#DIV/0!");
    assert.equal(codeOf(tDistDomain([1, 0.5], false)), "#DIV/0!");
    assert.equal(codeOf(tDistDomain([], false)), "#DIV/0!");
    assert.equal(codeOf(tDistDomain([1, 0], true)), "#NUM!");
    assert.equal(codeOf(tDistDomain([1, -1], false)), "#NUM!");
    assert.equal(codeOf(tDistDomain([1, 1], false)), undefined);
  });
});

const PROBABILITIES = [0, 1, 0.5, 0.3, 1e-9, 0.999999, -0.1, 1.5, 2, 1.0000001, 1.999];
const COUNTS = [0, 1, 2, 5, 10, 10.7, -1, -1e-6, -0.5, 0.5, INT32_MAX - 1, INT32_MAX, 3e9, 1e155, 1e300];
const POINTS = [0, 1, 2.5, -1e-6, 1e-300, 1e155, 1e300, 745];
const SHAPES = [1, 0.5, 2, 1e-300, 1e300, 0, -1];
const POPULATIONS = [20, 100, INT32_MAX - 1, INT32_MAX, 5, 0];

interface Generated {
  name: string;
  args: number[];
  cumulative?: boolean;
  domain: () => DomainAnswer;
}

const generators: ((random: () => number) => Generated)[] = [
  (random) => {
    const args = [pick(random, COUNTS), pick(random, PROBABILITIES), pick(random, PROBABILITIES)];
    return { name: "BINOM.INV", args, domain: () => binomInvDomain(args) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, COUNTS), pick(random, COUNTS), pick(random, PROBABILITIES)], coin(random)];
    return { name: "NEGBINOM.DIST", args, cumulative, domain: () => negbinomDomain(args) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, COUNTS), pick(random, COUNTS), pick(random, COUNTS), pick(random, POPULATIONS)], coin(random)];
    return { name: "HYPGEOM.DIST", args, cumulative, domain: () => hypergeomDomain(args, cumulative) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, COUNTS), pick(random, SHAPES)], coin(random)];
    return { name: "POISSON.DIST", args, cumulative, domain: () => poissonDomain(args) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, POINTS), pick(random, SHAPES), pick(random, SHAPES)], coin(random)];
    return { name: "GAMMA.DIST", args, cumulative, domain: () => gammaDomain(args, cumulative) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, POINTS), pick(random, SHAPES), pick(random, SHAPES)], coin(random)];
    return { name: "WEIBULL.DIST", args, cumulative, domain: () => weibullDomain(args, cumulative) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, POINTS), pick(random, SHAPES)], coin(random)];
    return { name: "EXPON.DIST", args, cumulative, domain: () => exponDomain(args) };
  },
  (random) => {
    const args = [pick(random, PROBABILITIES), pick(random, SHAPES), pick(random, SHAPES)];
    return { name: "BETA.INV", args, domain: () => betaInvDomain(args, [0, 1]) };
  },
  (random) => {
    const args = [pick(random, PROBABILITIES), pick(random, COUNTS)];
    return { name: "T.INV.2T", args, domain: () => tInvTwoTailedDomain(args) };
  },
  (random) => {
    const [args, cumulative] = [[pick(random, POINTS), pick(random, [0, 0.5, -0.5, 1, 3, -1])], coin(random)];
    return { name: "T.DIST", args, cumulative, domain: () => tDistDomain(args, cumulative) };
  },
];

const formulaOf = ({ name, args, cumulative }: Generated): string =>
  `=${name}(${[...args.map(String), ...(cumulative === undefined ? [] : [cumulative ? "TRUE" : "FALSE"])].join(",")})`;

describe("generated boundary arguments through the engine", () => {
  const seed = Number(process.env.DOMAINS_SEED ?? Date.now());
  const random = seededRandom(seed);
  const cases = Array.from({ length: GENERATED_CASES }, () => pick(random, generators)(random));
  const answers = valuesOf(cases.map(formulaOf));

  it(`answers what the domain decides wherever it decides (seed ${seed})`, () => {
    cases.forEach((generated, index) => {
      const decided = codeOf(generated.domain());
      if (decided !== undefined) assert.equal(errorCodeOf(answers[index]) ?? answers[index], decided, `${formulaOf(generated)} (seed ${seed})`);
    });
  });

  it(`answers T.INV.2T past 1 as the negated answer at 2 − p (seed ${seed})`, () => {
    const mirrored = cases.filter(({ name, args: [p = 0] }) => name === "T.INV.2T" && p > 1 && p < 2);
    const pairs = valuesOf(mirrored.flatMap(({ args: [p = 0, df = 0] }) => [`=T.INV.2T(${p},${df})`, `=T.INV.2T(${2 - p},${df})`]));
    mirrored.forEach((generated, index) => {
      const [past, below] = [pairs[2 * index], pairs[2 * index + 1]];
      if (typeof below !== "number") return assert.equal(past, below, formulaOf(generated));
      assert.ok(
        typeof past === "number" && Math.abs(past + below) <= MIRROR_TOLERANCE * Math.abs(below),
        `${formulaOf(generated)}: ${String(past)} vs ${below}`,
      );
    });
  });
});

describe("PROB and CHISQ.TEST", () => {
  it("PROB holds nothing between a lower bound above the upper, and is #DIV/0! with no numeric pairs", () => {
    assert.deepEqual(valuesOf(["=PROB({1,2,3,4},{0.1,0.2,0.3,0.4},3,2)", "=PROB({1,2,3,4},{0.1,0.2,0.3,0.4},2,3)", '=PROB({"a","b"},{"c","d"},1)']), [
      0,
      0.5,
      "#DIV/0!",
    ]);
  });

  it("CHISQ.TEST sums a negative expected count and refuses only a negative statistic", () => {
    const [accepted, refused, zero] = valuesOf(["=CHISQ.TEST({-1,-2},{3,-4})", "=CHISQ.TEST({1,2},{-3,4})", "=CHISQ.TEST({1,2},{0,-4})"]);
    assert.ok(typeof accepted === "number" && Math.abs(accepted - EXCEL_NEGATIVE_EXPECTED_P) < EXCEL_P_TOLERANCE, String(accepted));
    assert.deepEqual([refused, zero], ["#NUM!", "#DIV/0!"]);
  });
});

describe("Excel's recorded answers", () => {
  recordedCases("distribution-domains-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
