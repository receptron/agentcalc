// The pool runs the real worker (calculationWorker.ts beside the pool), so these are the time and memory limits as the server meets them.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { CalculationReply } from "../src/calculation.ts";
import { CalculationPool } from "../src/calculationPool.ts";
import { CALCULATION_TIMEOUT_MS, MAX_OUTPUT_CELLS } from "../src/limits.ts";

const SHORT_TIMEOUT_MS = 1_000;
const SMALL_HEAP_MB = 32;
// Takes far longer than SHORT_TIMEOUT_MS: about a million squarings through the array evaluator.
const SLOW_FORMULA = "=SUM(SEQUENCE(1000,1000)^2)";

const evaluate = (pool: CalculationPool, formula: string): Promise<CalculationReply> => pool.run({ tool: "evaluate_formula", input: { formula } });

const answerOf = (reply: CalculationReply): unknown => {
  assert.equal(reply.kind, "answer", JSON.stringify(reply).slice(0, 200));
  return reply.kind === "answer" ? reply.answer : undefined;
};

describe("CalculationPool", () => {
  const pools: CalculationPool[] = [];
  const poolWith = (options: ConstructorParameters<typeof CalculationPool>[0]) => {
    const pool = new CalculationPool(options);
    pools.push(pool);
    return pool;
  };
  after(() => Promise.all(pools.map((pool) => pool.close())));

  it("answers as the handler does, and refuses what the handler refuses", async () => {
    const pool = poolWith({});
    assert.deepEqual(answerOf(await evaluate(pool, "=1+2")), { sheet: "Sheet1", at: "A1", value: 3, spilled: false, truncated: false });
    assert.equal((await pool.run({ tool: "evaluate_formula", input: { formula: "=1", at: "A0" } })).kind, "refused");
  });

  it(`finishes =SEQUENCE(1024,1024) within the default ${CALCULATION_TIMEOUT_MS} ms`, async () => {
    const answer = answerOf(await evaluate(poolWith({}), "=SEQUENCE(1024,1024)"));
    assert.ok(typeof answer === "object" && answer !== null && "truncated" in answer && "value" in answer && Array.isArray(answer.value));
    assert.equal(answer.truncated, true);
    assert.equal(answer.value.length * 1024 <= MAX_OUTPUT_CELLS, true);
  });

  it("stops a calculation past its time limit, then answers the next call", async () => {
    const pool = poolWith({ timeout_ms: SHORT_TIMEOUT_MS });
    const started = performance.now();
    const stopped = await evaluate(pool, SLOW_FORMULA);
    assert.deepEqual(stopped.kind, "refused");
    assert.match(stopped.kind === "refused" ? stopped.message : "", /ran longer than 1 s and was stopped/);
    assert.ok(performance.now() - started < SHORT_TIMEOUT_MS * 5, "stopped near the limit, not at the calculation's end");
    assert.equal(answerOf(await evaluate(pool, "=2*3")) !== undefined, true);
  });

  it("stops a calculation past its memory limit without stopping the server", async () => {
    const pool = poolWith({ heapLimit_mb: SMALL_HEAP_MB });
    const stopped = await evaluate(pool, "=SEQUENCE(1024,1024)");
    assert.equal(stopped.kind, "refused");
    assert.match(stopped.kind === "refused" ? stopped.message : "", /needed more than 32 MB of JavaScript heap/);
    assert.deepEqual(answerOf(await evaluate(pool, "=2*3")), { sheet: "Sheet1", at: "A1", value: 6, spilled: false, truncated: false });
  });

  it("answers calls made at once, a slow one not holding up a quick one", async () => {
    const pool = poolWith({ timeout_ms: SHORT_TIMEOUT_MS });
    const slow = evaluate(pool, SLOW_FORMULA);
    const quick = await Promise.all(["=1", "=2", "=3"].map((formula) => evaluate(pool, formula)));
    assert.deepEqual(
      quick.map((reply) => {
        const answer = answerOf(reply);
        return typeof answer === "object" && answer !== null && "value" in answer ? answer.value : undefined;
      }),
      [1, 2, 3],
    );
    assert.equal((await slow).kind, "refused");
  });

  it("runs at most maxActiveWorkers at once, a further call starting when one ends", async () => {
    const pool = poolWith({ timeout_ms: SHORT_TIMEOUT_MS, maxActiveWorkers: 1 });
    const slow = evaluate(pool, SLOW_FORMULA);
    const quick = evaluate(pool, "=7");
    const first = await Promise.race([slow.then(() => "slow"), quick.then(() => "quick")]);
    assert.equal(first, "slow", "the waiting call ran only after the running one was stopped");
    assert.equal((await slow).kind, "refused");
    assert.equal((await quick).kind, "answer");
  });
});

describe("CalculationPool: close", () => {
  it("on close, answers the running and the waiting calls, and refuses later ones", async () => {
    const pool = new CalculationPool({ maxActiveWorkers: 1 });
    const running = evaluate(pool, SLOW_FORMULA);
    const waiting = evaluate(pool, "=1");
    await pool.close();
    const replies = await Promise.all([running, waiting, evaluate(pool, "=1")]);
    replies.forEach((reply) => assert.match(reply.kind === "refused" ? reply.message : JSON.stringify(reply), /shutting down/));
  });
});
