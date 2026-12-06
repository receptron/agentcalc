// Text ordering in the lookups (#199): approximate VLOOKUP/MATCH sorted text with case counted, and
// XLOOKUP/XMATCH match modes -1 and 1 only looked for numbers, so a text never found its neighbour.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareLookupValues, isNearerOnSide } from "../../src/engine/functions/lookup-math.ts";
import { valuesOf } from "./formulaColumns.ts";
import { valueBelow } from "./formulaAnswers.ts";

const sign = (value: number): number => (value < 0 ? -1 : value > 0 ? 1 : 0);

describe("compareLookupValues", () => {
  it("orders text in both directions without regard to case", () => {
    assert.ok(compareLookupValues("a", "b") < 0);
    assert.ok(compareLookupValues("b", "a") > 0);
    assert.equal(compareLookupValues("A", "a"), 0);
  });

  it("handles empty text and blanks in both directions", () => {
    assert.ok(compareLookupValues("", "a") < 0);
    assert.ok(compareLookupValues("a", "") > 0);
    assert.equal(compareLookupValues("", ""), 0);
  });

  it("keeps numeric ordering and the existing mixed-type ordering", () => {
    assert.ok(compareLookupValues(1, 2) < 0);
    assert.ok(compareLookupValues(2, 1) > 0);
    assert.equal(sign(compareLookupValues(1, "a")), -sign(compareLookupValues("a", 1)));
  });
});

describe("case-insensitive text ordering in lookups", () => {
  it("uses Excel ordering for approximate VLOOKUP and MATCH", () => {
    assert.deepEqual(
      valuesOf(
        ['=VLOOKUP("b",A1:B3,2,TRUE)', '=MATCH("b",A1:A3,1)'],
        [
          ["A", "B", "C"],
          ["a-val", "b-val", "c-val"],
        ],
      ),
      ["b-val", 2],
    );
  });

  it("finds the next smaller or larger text in XLOOKUP and XMATCH", () => {
    assert.deepEqual(
      valuesOf(
        ['=XLOOKUP("b",A1:A2,B1:B2,"NF",-1)', '=XLOOKUP("b",A1:A2,B1:B2,"NF",1)', '=XMATCH("b",A1:A2,1)'],
        [
          ["a", "c"],
          ["A", "C"],
        ],
      ),
      ["A", "C", 2],
    );
  });

  it("matches descending text with MATCH approximate mode", () => {
    assert.equal(valuesOf(['=MATCH("b",A1:A3,-1)'], [["C", "B", "A"]])[0], 2);
  });
});

describe("isNearerOnSide", () => {
  it("takes an item on the asked side when nothing was found yet", () => {
    assert.equal(isNearerOnSide("a", "b", undefined, -1), true);
    assert.equal(isNearerOnSide("c", "b", undefined, 1), true);
    assert.equal(isNearerOnSide(1, 2, undefined, -1), true);
  });

  it("refuses an item on the other side or equal to the target", () => {
    assert.equal(isNearerOnSide("c", "b", undefined, -1), false);
    assert.equal(isNearerOnSide("a", "b", undefined, 1), false);
    assert.equal(isNearerOnSide("B", "b", undefined, -1), false);
  });

  it("takes an item only when it is nearer than the best so far, keeping the first of a tie", () => {
    assert.equal(isNearerOnSide(5, 10, 3, -1), true);
    assert.equal(isNearerOnSide(3, 10, 5, -1), false);
    assert.equal(isNearerOnSide(12, 10, 15, 1), true);
    assert.equal(isNearerOnSide("A", "b", "a", -1), false);
  });

  it("orders the kinds as XLOOKUP does: numbers, texts, logicals, errors, blanks", () => {
    assert.equal(isNearerOnSide("1", 2, undefined, -1), false);
    assert.equal(isNearerOnSide("1", 2, undefined, 1), true);
    assert.equal(isNearerOnSide(1, "b", undefined, -1), true);
    assert.equal(isNearerOnSide(true, 2, undefined, -1), false);
    assert.equal(isNearerOnSide(true, "b", undefined, 1), true);
    assert.equal(isNearerOnSide("", "b", undefined, -1), true);
    assert.equal(isNearerOnSide(null, true, undefined, 1), true);
    assert.equal(isNearerOnSide("z", 2, 3, 1), false);
  });
});

describe("approximate lookups over logical values", () => {
  it("order FALSE before TRUE", () => {
    assert.equal(compareLookupValues(false, true) < 0, true);
    assert.equal(compareLookupValues(true, true), 0);
    assert.equal(isNearerOnSide(false, true, undefined, -1), true);
    assert.equal(isNearerOnSide(true, false, undefined, 1), true);
    assert.equal(isNearerOnSide(1, true, undefined, -1), true);
    assert.equal(isNearerOnSide(1, true, false, -1), false);
  });

  it("find the next smaller or larger logical value", () => {
    assert.equal(valueBelow([[false, "F"]], '=XLOOKUP(TRUE,A1:A1,B1:B1,"NF",-1)'), "F");
    assert.equal(valueBelow([[true, "T"]], '=XLOOKUP(FALSE,A1:A1,B1:B1,"NF",1)'), "T");
    assert.equal(valueBelow([[true, "T"]], '=XLOOKUP(FALSE,A1:A1,B1:B1,"NF",-1)'), "NF");
  });
});
