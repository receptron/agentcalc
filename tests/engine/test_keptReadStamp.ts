// A range read stands while it calculates nothing and neither count of its stamp moved: every
// combination of the three conditions and of the two counts, each way.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSameStamp, keptReadStands, readCalculatesNothing, type ReadConditions, type ReadStamp } from "../../src/engine/keptReadStamp.ts";

const QUIET: ReadConditions = { traced: false, spillPending: false, formulasAnswered: true };
const STAMP: ReadStamp = { undone: 2, spilled: 5 };
const FLAGS = [false, true];

const everyCondition = (): ReadConditions[] =>
  FLAGS.flatMap((traced) => FLAGS.flatMap((spillPending) => FLAGS.map((formulasAnswered) => ({ traced, spillPending, formulasAnswered }))));

describe("readCalculatesNothing", () => {
  it("holds only when nothing is traced, no spill is pending and every formula is answered", () =>
    everyCondition().forEach((conditions) =>
      assert.equal(
        readCalculatesNothing(conditions),
        !conditions.traced && !conditions.spillPending && conditions.formulasAnswered,
        JSON.stringify(conditions),
      ),
    ));
});

describe("isSameStamp", () => {
  it("is the same stamp only when both counts match", () => {
    assert.equal(isSameStamp(STAMP, { ...STAMP }), true);
    assert.equal(isSameStamp(STAMP, { ...STAMP, undone: 3 }), false);
    assert.equal(isSameStamp(STAMP, { ...STAMP, spilled: 6 }), false);
    assert.equal(isSameStamp(STAMP, { undone: 0, spilled: 0 }), false);
  });
});

describe("keptReadStands", () => {
  it("stands for a read kept at the same stamp that calculates nothing", () => assert.equal(keptReadStands(STAMP, { ...STAMP }, QUIET), true));

  it("does not stand when nothing was kept", () => assert.equal(keptReadStands(undefined, STAMP, QUIET), false));

  it("does not stand once an undone probe or a spill moved the stamp", () => {
    assert.equal(keptReadStands(STAMP, { ...STAMP, undone: STAMP.undone + 1 }, QUIET), false);
    assert.equal(keptReadStands(STAMP, { ...STAMP, spilled: STAMP.spilled + 1 }, QUIET), false);
  });

  it("does not stand while reading would calculate something", () =>
    everyCondition()
      .filter((conditions) => !readCalculatesNothing(conditions))
      .forEach((conditions) => assert.equal(keptReadStands(STAMP, { ...STAMP }, conditions), false, JSON.stringify(conditions))));
});
