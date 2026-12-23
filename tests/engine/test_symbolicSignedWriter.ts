// The rules DERIV.TEXT's Algebra and INTEG.TEXT's ExactWriter share through SignedWriter, held by both writers over
// generated operands; the seed prints (rerun with SIGNED_WRITER_SEED=<seed>).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ExactWriter } from "../../src/engine/functions/symbolic-exact-writer.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import type { SignedWriter } from "../../src/engine/functions/symbolic-signed-writer.ts";
import { Algebra } from "../../src/engine/functions/symbolic-simplify.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["SIGNED_WRITER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 400;
const BODIES = ["x", "y", "2", "0.5", "-x", "-(x*y)", "x^2", "EXP(x)", "-COSH(x)", "x/y", "x-y", "-0", "1E-320", "-1E-320", "SINH(x)"];

type Writer = SignedWriter & { add: (left: Expr, right: Expr) => Expr; subtract: (left: Expr, right: Expr) => Expr };
const WRITERS: [string, (store: ExprStore) => Writer][] = [
  ["Algebra", (store) => new Algebra(store)],
  ["ExactWriter", (store) => new ExactWriter(store)],
];

function parsedIn(store: ExprStore, body: string): Expr {
  const node = parseBody(body, ["x", "y"], store);
  assert.ok(node !== null, body);
  return node;
}

function checkIdentities(writer: Writer, operand: Expr, other: Expr): void {
  const [zero, one] = [writer.store.number(0), writer.store.number(1)];
  assert.equal(writer.multiply(zero, operand), zero);
  assert.equal(writer.multiply(operand, zero), zero);
  assert.equal(writer.multiply(one, operand), operand);
  assert.equal(writer.multiply(operand, one), operand);
  // A written -0 reads as 0 once negated, so negating it twice answers 0.
  const negatedZero = operand.kind === "negate" && operand.operand === zero;
  assert.equal(writer.negate(writer.negate(operand)), negatedZero ? zero : operand);
  assert.equal(writer.add(zero, operand), operand);
  assert.equal(writer.add(operand, zero), operand);
  assert.equal(writer.subtract(operand, zero), operand);
  assert.equal(writer.subtract(zero, operand), writer.negate(operand));
  if (operand.kind === "negate") assert.equal(writer.multiply(operand, other), writer.negate(writer.multiply(operand.operand, other)));
}

describe(`SignedWriter's shared rules (seed ${SEED}; rerun with SIGNED_WRITER_SEED=${SEED})`, () => {
  WRITERS.forEach(([name, make]) => {
    it(`${name} keeps 0 and 1, undoes a double minus and pulls a factor's minus out`, () => {
      forTrials(SEED, TRIALS, (random) => {
        const store = new ExprStore();
        checkIdentities(make(store), parsedIn(store, pick(random, BODIES)), parsedIn(store, pick(random, BODIES)));
      });
    });

    it(`${name} writes a negative number as the negation of its magnitude, and leaves 0 unnegated`, () => {
      const store = new ExprStore();
      const writer = make(store);
      [2, 0.5, 1e-320].forEach((magnitude) => assert.equal(writer.number(-magnitude), store.negateNode(store.number(magnitude))));
      [0, -0].forEach((zero) => assert.equal(writer.number(zero), store.number(0)));
      assert.equal(writer.negate(store.number(0)), store.number(0));
    });

    it(`${name} pulls a minus out of either factor of a product`, () => {
      const store = new ExprStore();
      const writer = make(store);
      const [x, y] = [parsedIn(store, "x"), parsedIn(store, "y")];
      const product = store.negateNode(store.arithmetic("*", x, y));
      assert.equal(writer.multiply(store.negateNode(x), y), product);
      assert.equal(writer.multiply(x, store.negateNode(y)), product);
    });
  });
});
