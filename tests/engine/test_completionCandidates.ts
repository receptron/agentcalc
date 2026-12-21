import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { completionCandidates } from "../../src/engine/functions/completion-candidates.ts";

describe("completionCandidates", () => {
  it("keeps the estimates not below the least, in coordinate order", () => {
    assert.deepEqual(completionCandidates([0.5, 0.9, 0.2, 0.9, 0.8], 0.8, 10), [1, 3, 4]);
  });

  it("keeps an estimate equal to the least", () => {
    assert.deepEqual(completionCandidates([0.7, 0.8], 0.8, 10), [1]);
  });

  it("stops at the limit, keeping the first ones", () => {
    assert.deepEqual(completionCandidates([1, 1, 1, 1, 1], 1, 2), [0, 1]);
  });

  it("keeps every coordinate up to the limit when the least is -Infinity", () => {
    assert.deepEqual(completionCandidates([-5, 0, 3], -Infinity, 10), [0, 1, 2]);
    assert.deepEqual(completionCandidates([-5, 0, 3], -Infinity, 1), [0]);
  });

  it("scans a long run of tied estimates but keeps only the limit", () => {
    const tied = Array.from({ length: 100_000 }, () => 0.5);
    assert.deepEqual(completionCandidates(tied, 0.5, 3), [0, 1, 2]);
  });

  it("keeps none for no estimates, a limit of 0, or every estimate below the least", () => {
    assert.deepEqual(completionCandidates([], 0, 5), []);
    assert.deepEqual(completionCandidates([1, 2], 0, 0), []);
    assert.deepEqual(completionCandidates([1, 2], 3, 5), []);
  });

  it("keeps a NaN estimate, which is not below the least, and skips none for a NaN least", () => {
    assert.deepEqual(completionCandidates([Number.NaN, 0], 1, 5), [0]);
    assert.deepEqual(completionCandidates([0, 1], Number.NaN, 5), [0, 1]);
  });

  it("keeps an infinite estimate and drops -Infinity below a finite least", () => {
    assert.deepEqual(completionCandidates([Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY], 0, 5), [0]);
  });

  it("keeps none for a negative limit", () => {
    assert.deepEqual(completionCandidates([1, 2], 0, -1), []);
  });
});
