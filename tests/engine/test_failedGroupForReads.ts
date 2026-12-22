// How a failed bracket group is written for the reads past it: so a missing sheet stops those reads where the bare
// spelling's would stop.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { failedGroupForReads } from "../../src/engine/failedGroupForReads.ts";

const isAbsent = (ref: string): boolean => ref.startsWith("Absent!");

describe("failedGroupForReads", () => {
  it("is 0 for a group naming no missing sheet", () => {
    assert.equal(failedGroupForReads("", "1/0", "-B2", isAbsent), "0");
    assert.equal(failedGroupForReads("A1+", "B1*Sheet2!C1", "", isAbsent), "0");
    assert.equal(failedGroupForReads("", "", "", isAbsent), "0");
    assert.equal(failedGroupForReads("", '"Absent!A1"&1', "", isAbsent), "0");
  });

  it("keeps a missing reference alone where the bare spelling has it as a lone comparison side", () => {
    assert.equal(failedGroupForReads("", "Absent!A1=B1", "=1", isAbsent), "Absent!A1");
    assert.equal(failedGroupForReads("B1=", "Absent!A1", "", isAbsent), "Absent!A1");
    assert.equal(failedGroupForReads("", "B1=Absent!A1+1", "", isAbsent), "Absent!A1*1");
  });

  it("puts it inside an operand where the bare spelling does", () => {
    assert.equal(failedGroupForReads("", "Absent!A1*2", "=A1", isAbsent), "Absent!A1*1");
    assert.equal(failedGroupForReads("1+", "Absent!A1*2", "", isAbsent), "Absent!A1*1");
    assert.equal(failedGroupForReads('"a"&', "Absent!A1", "&B1", isAbsent), "Absent!A1*1");
  });

  it("names the last missing reference when it names several and none stands alone", () => {
    assert.equal(failedGroupForReads("", "Absent!A1+Absent!B2", "", isAbsent), "Absent!B2*1");
  });
});
