// Check the eleven round 2 number theory formulas, spills and errors against the SymPy 1.14.0
// and brute-force references from tests/tools/generate_number_theory_2_reference.py.
// Replay the printed seed for identities and least logarithms with
// NUMBER_THEORY_2_SEED=<seed> node --import tsx --test tests/engine/test_numberTheory2.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, seededRandom } from "./seededRandom.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { divisorSigma, divisors, mobius } from "../../src/engine/functions/number-theory-divisors-math.ts";
import { factorInteger, greatestCommonDivisor, isPrime, powerMod, totient } from "../../src/engine/functions/number-theory-math.ts";
import { chineseRemainder, jacobiSymbol, primitiveRoot, NO_SOLUTION } from "../../src/engine/functions/congruences-math.ts";
import { discreteLog } from "../../src/engine/functions/discrete-log-math.ts";
import { fibonacci, lucas } from "../../src/engine/functions/number-theory-sequences-math.ts";
import { primePi } from "../../src/engine/functions/prime-counting-math.ts";

type Argument = number | string | number[];
interface Reference {
  function: string;
  args: Argument[];
  expected: unknown;
}
const isReference = (value: unknown): value is Reference =>
  isObject(value) && typeof Reflect.get(value, "function") === "string" && Array.isArray(Reflect.get(value, "args")) && Reflect.has(value, "expected");
const codeOf = (value: unknown) => (isSpreadsheetErrorValue(value) ? value.code : value);
const columns = ["A1", "B1", "C1"];
// Array literals round numeric tokens to 15 digits. Keep longer integers exact as digit text.
const FIRST_LONG_LITERAL = 10 ** 15;
const literal = (n: number) => (Math.abs(n) >= FIRST_LONG_LITERAL ? `"${n}"` : String(n));
function argument(arg: Argument, index: number) {
  if (Array.isArray(arg)) return `{${arg.map(literal).join(",")}}`;
  return typeof arg === "number" ? columns[index] : `"${arg}"`;
}

it("matches every generated number theory reference", () => {
  const cases = referenceCases("number-theory-2-reference.json", isReference);
  assert.deepEqual(new Set(cases.map((testCase) => testCase.function)), new Set(signatures));
  cases.forEach(({ function: name, args, expected }) => {
    const formula = `=${name}(${args.map(argument).join(",")})`;
    const result = spilledBeside(formula, [args.map((arg) => (typeof arg === "number" ? arg : ""))]);
    const actual = Array.isArray(expected) ? result.map((row) => row.map(codeOf)) : codeOf(result[0]?.[0]);
    assert.deepEqual(actual, expected, `${formula} with ${JSON.stringify(args)}`);
  });
});

const check = (cases: [string, number | string][]) => cases.forEach(([call, expected]) => assert.equal(codeOf(formulaValue("=" + call)), expected, call));
const errors = (code: string, calls: string[]) => check(calls.map((call) => [call, code]));

it("answers the known divisor and prime values", () => {
  assert.deepEqual(spilledBeside("=DIVISORS(-12)", [[""]]), [[1], [2], [3], [4], [6], [12]]);
  assert.deepEqual(spilledBeside('=DIVISORS("18446744073709551557")', [[""]]), [[1], ["#NUM!"]]);
  check([
    ["DIVISORSIGMA(12)", 28],
    ["DIVISORSIGMA(12,)", 28],
    ["DIVISORSIGMA(12,0)", 6],
    ["DIVISORSIGMA(12,2)", 210],
    ["DIVISORSIGMA(2,52)", 4503599627370497],
    ['DIVISORSIGMA(1,"18446744073709551615")', 1],
    ["MOBIUS(1)", 1],
    ["MOBIUS(4)", 0],
    ["MOBIUS(30)", -1],
    ["PRIMEPI(-10)", 0],
    ["PRIMEPI(10^10)", 455052511],
    ["PRIMEPI(10^11)", 4118054813],
  ]);
});

it("finds the smallest roots and congruence solutions", () => {
  check([
    ["PRIMITIVEROOT(2)", 1],
    ["PRIMITIVEROOT(4)", 3],
    ["PRIMITIVEROOT(18)", 5],
    ["JACOBISYMBOL(-1,7)", -1],
    ["JACOBISYMBOL(0,1)", 1],
    ["CRT({2,3,2},{3,5,7})", 23],
    ["CRT({2;4},{6,8})", 20],
    ['CRT({0,2},{"9007199254740992",3})', 2 ** 53],
    ["DISCRETELOG(0,2,8)", 3],
    ["DISCRETELOG(4,2,12)", 2],
    ["DISCRETELOG(1,0,7)", 0],
    ["DISCRETELOG(0,0,1)", 0],
    ["DISCRETELOG(-1,2,11)", 5],
    // SymPy 1.14.0 refuses this nonunit base, but repeated multiplication first reaches 225418 at exponent 117560.
    ["DISCRETELOG(225418,375528,749402)", 117560],
    ["CRT({0,1;2,3},{2,3,5,7})", 52],
    // Exponents 0 and 1 are answered before the baby-step table that limits large prime factors.
    ["DISCRETELOG(1,2,20000000687)", 0],
    ["DISCRETELOG(2,2,20000000687)", 1],
    // 4 has prime order 9999999701 mod 19999999403, just under 100000², so the table is the full limit wide, and the
    // largest exponent is found on the last giant step.
    ["DISCRETELOG(4999999851,4,19999999403)", 9999999700],
    ['DISCRETELOG("36028797018963969",3,"72057594037927936")', 2 ** 53],
  ]);
  errors("#NUM!", ['DISCRETELOG("36028797018963971",3,"72057594037927936")']);
});

it("includes negative indices and the last exact terms", () => {
  check([
    ["FIBONACCI(-8)", -21],
    ["FIBONACCI(-7)", 13],
    ["LUCAS(-3)", -4],
    ["LUCAS(-4)", 7],
    ["FIBONACCI(78)", 8944394323791464],
    ["LUCAS(76)", 7639424778862807],
    ["PARTITIONS(-1)", 0],
    ["PARTITIONS(0)", 1],
    ["PARTITIONS(299)", 8620496275465025],
  ]);
  errors("#NUM!", ["FIBONACCI(-79)", "LUCAS(77)", "PARTITIONS(300)", 'FIBONACCI("18446744073709551615")', "LUCAS(-2^52)", "PARTITIONS(2^53)"]);
});

it("rejects invalid domains and excessive powers or counts", () => {
  errors("#NUM!", [
    "DIVISORSIGMA(0)",
    "DIVISORSIGMA(2,-1)",
    "DIVISORSIGMA(2,53)",
    "DIVISORSIGMA(2,2^53)",
    "MOBIUS(-1)",
    "PRIMEPI(10^11+1)",
    "PRIMITIVEROOT(1)",
    "JACOBISYMBOL(1,2)",
    "JACOBISYMBOL(1,-1)",
  ]);
  errors("#CALC!", ["DIVISORS(0)"]);
});

it("checks modulus inputs and distinguishes missing solutions from excessive work", () => {
  errors("#NUM!", [
    "CRT({1,2},{3,0})",
    "CRT(1,-2)",
    "CRT({1.5},3)",
    "CRT(1,2.5)",
    'CRT({-1,-1},{"9007199254740992",3})',
    "DISCRETELOG(1,2,0)",
    "DISCRETELOG(4,2,20000000687)",
  ]);
  errors("#N/A", ["PRIMITIVEROOT(8)", "PRIMITIVEROOT(15)", "CRT({2,3},{6,8})", "DISCRETELOG(3,2,8)", "DISCRETELOG(3,4,7)"]);
  errors("#VALUE!", ["CRT({1,2},3)", "CRT(,3)", 'CRT({1,""},{2,3})', 'CRT(1,"bad")', "CRT(TRUE,2)"]);
  errors("#N/A", ["CRT({1,#N/A},{3,5})", "CRT({1,2},{#N/A,3})"]);
  errors("#DIV/0!", ["CRT(1/0,3)", "DIVISORSIGMA(1,1/0)", "DISCRETELOG(1,1/0,2)"]);
});

// Each function's least and greatest argument counts.
const arities: Record<string, [number, number]> = {
  DIVISORS: [1, 1],
  DIVISORSIGMA: [1, 2],
  MOBIUS: [1, 1],
  PRIMEPI: [1, 1],
  PRIMITIVEROOT: [1, 1],
  JACOBISYMBOL: [2, 2],
  CRT: [2, 2],
  DISCRETELOG: [3, 3],
  FIBONACCI: [1, 1],
  LUCAS: [1, 1],
  PARTITIONS: [1, 1],
};
const signatures = Object.keys(arities);
const callWith = (name: string, count: number): string => `${name}(${Array.from({ length: count }, () => "1").join(",")})`;
it("checks arity and exact integer inputs for every function", () => {
  signatures.forEach((name) => {
    const tail = name === "DISCRETELOG" ? ",2,7" : ["JACOBISYMBOL", "CRT"].includes(name) ? ",3" : "";
    const call = (arg: string) => `${name}(${arg}${tail})`;
    errors("#VALUE!", ['""', '"7a"', "TRUE"].map(call));
    errors("#NUM!", ["1.5", "2^53+2", '"18446744073709551616"'].map(call));
    errors("#DIV/0!", [call("1/0")]);
    const [least, greatest] = arities[name] ?? [0, 0];
    errors("#ERROR!", [callWith(name, least - 1), callWith(name, greatest + 1)]);
  });
});

it("reads blank cells as zero and distinguishes empty text in ranges", () => {
  assert.deepEqual(spilledBeside("=FIBONACCI(A1:C1)", [[7, "", '=""']]), [[13, 0, "#VALUE!"]]);
  assert.deepEqual(
    spilledBeside("=CRT(A1:B1,A2:B2)", [
      ["", 2],
      [3, 5],
    ]),
    [[12]],
  );
  assert.deepEqual(
    spilledBeside("=CRT(A1:B1,A2:B2)", [
      ['=""', 2],
      [3, 5],
    ]),
    [["#VALUE!"]],
  );
});

it("answers element by element over arrays", () => {
  const cases: [string, number[]][] = [
    ["DIVISORSIGMA({2,3})", [3, 4]],
    ["MOBIUS({2,4})", [-1, 0]],
    ["PRIMEPI({1,5})", [0, 3]],
    ["PRIMITIVEROOT({2,5})", [1, 2]],
    ["JACOBISYMBOL({1,2},3)", [1, -1]],
    ["DISCRETELOG({1,4},2,7)", [0, 2]],
    ["DIVISORSIGMA(12,{0,2})", [6, 210]],
    ["DISCRETELOG(4,{2,3},{7,17})", [2, 12]],
    ["FIBONACCI({0,5})", [0, 5]],
    ["LUCAS({0,5})", [2, 11]],
    ["PARTITIONS({0,5})", [1, 7]],
  ];
  cases.forEach(([call, expected]) => assert.deepEqual(spilledBeside("=" + call, [[""]]), [expected], call));
});

const SEED = Number(process.env["NUMBER_THEORY_2_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
// The brute-force discrete logarithms draw a modulus from LEAST_MODULUS up to, not including, MODULUS_LIMIT.
const LEAST_MODULUS = 2;
const MODULUS_LIMIT = 3001;
const random = seededRandom(SEED);
const draw = (limit: number) => BigInt(Math.floor(random() * limit) + 1);

function checkDivisors(n: bigint) {
  const ds = divisors(n);
  assert.ok(ds);
  assert.ok(ds.every((d) => n % d === 0n));
  assert.equal(
    ds.reduce((s, d) => s + (mobius(d) ?? 0n), 0n),
    n === 1n ? 1n : 0n,
  );
  assert.equal(divisorSigma(n, 0n), BigInt(ds.length));
  assert.equal(
    divisorSigma(n, 1n),
    ds.reduce((s, d) => s + d, 0n),
  );
}

function checkCongruences(n: bigint) {
  const m = draw(1000);
  const x = draw(100000);
  const result = chineseRemainder([x % m, x % n], [m, n]);
  assert.equal(result, x % ((m * n) / greatestCommonDivisor(m, n)));
  const b = draw(100);
  const target = powerMod(b, x, n);
  const log = discreteLog(target, b, n);
  assert.ok(log !== null && log >= 0n && log <= x);
  assert.equal(powerMod(b, log, n), target);
  const odd = 2n * n + 1n;
  const left = jacobiSymbol(m, odd);
  const right = jacobiSymbol(b, odd);
  assert.ok(left !== null && right !== null);
  assert.equal(jacobiSymbol(m * b, odd), left * right);
}

function checkRoot(n: bigint) {
  const g = primitiveRoot(n);
  if (g === NO_SOLUTION) return;
  const phi = totient(n);
  assert.ok(g !== null && phi !== null);
  assert.equal(powerMod(g, phi, n), 1n);
  assert.ok(factorInteger(phi)?.every(([p]) => powerMod(g, phi / p, n) !== 1n));
}

describe(`number theory identities (NUMBER_THEORY_2_SEED=${SEED})`, () => {
  it("finds the first matching power or reports no discrete logarithm", () => {
    forTrials(SEED, TRIALS, (next) => {
      const n = LEAST_MODULUS + Math.floor(next() * (MODULUS_LIMIT - LEAST_MODULUS));
      const a = Math.floor(next() * n);
      const b = Math.floor(next() * n);
      const state = { power: 1, x: 0 };
      while (state.x <= n && state.power !== a) {
        state.power = (state.power * b) % n;
        state.x++;
      }
      const call = `DISCRETELOG(${a},${b},${n})`;
      check([[call, state.x <= n ? state.x : "#N/A"]]);
    });
  });

  it("checks divisors, congruences, orders, prime counts and sequences", () => {
    checkDivisors(1n);
    Array.from({ length: TRIALS }, () => draw(10000) + 1n).forEach((n) => {
      checkDivisors(n);
      checkCongruences(n);
      checkRoot(n);
      assert.equal(Number(primePi(n)) - Number(primePi(n - 1n)), Number(isPrime(n)));
      const i = draw(150) - 75n;
      const left = fibonacci(i - 1n);
      const right = fibonacci(i + 1n);
      assert.ok(left !== null && right !== null);
      assert.equal(lucas(i), left + right);
      assert.equal(fibonacci(i), right - left);
    });
  });
});
