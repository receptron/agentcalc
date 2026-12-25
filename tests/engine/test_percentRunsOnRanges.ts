// A run of postfix `%` on an operand holding a range is one bracket too when the operand is a whole reference or holds its
// ranges inside a call or group of its own: `=SUM(A2:A3)` followed by a thousand `%` overflowed the stack (#ERROR!, #502).
// A range chain of any other shape, or a `:` with nothing on one side, keeps a bracket per `%`.

import { describe, it } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { percentAsDivision } from "../../src/engine/percentOperator.ts";
import { spilledBlockBeside, valuesOn } from "./formulaAnswers.ts";

// A run longer than the nested form's depth could take, inside Excel's longest formula.
const LONG_RUN = 3000;
const percents = (count: number): string => "%".repeat(count);
const RUN_CHILD = fileURLToPath(new URL("./percentRunChild.ts", import.meta.url));
// Levels enough that reading the chain with a fresh memo per group takes minutes, while one memo takes about a second.
const DEEP_NESTING = 1000;
// Far above the memoized read on a loaded machine, far below the minutes of the unmemoized one.
const DEEP_TIMEOUT_MS = 60_000;

describe("a % run on an operand holding a range", () => {
  it("is one bracket when every : sits inside a call or group of the operand", () => {
    assert.equal(percentAsDivision("SUM(A2:A3)%%%"), "(SUM(A2:A3)/100/100/100)");
    assert.equal(percentAsDivision("(A1:A2)%%"), "((A1:A2)/100/100)");
    assert.equal(percentAsDivision("INDEX(A1:B2,1,0)%%"), "(INDEX(A1:B2,1,0)/100/100)");
    assert.equal(
      percentAsDivision("SUM($A:$A,S!A1:A2,'My Sheet'!B1:B2,INDEX(A1:B2,1,0):A2)%%"),
      "(SUM($A:$A,S!A1:A2,'My Sheet'!B1:B2,INDEX(A1:B2,1,0):A2)/100/100)",
    );
    assert.equal(percentAsDivision("(A1:A2+1/100)%%%"), "((A1:A2+1/100)/100/100/100)");
    assert.equal(percentAsDivision("SUM((A1):(B2))%%"), "(SUM((A1):(B2))/100/100)");
    assert.equal(percentAsDivision("SUM(A1:'A(B)'!A2)%%"), "(SUM(A1:'A(B)'!A2)/100/100)");
  });

  it("is one bracket when the operand is a whole reference, a range chain included", () => {
    assert.equal(percentAsDivision("A1:A2%%%"), "(A1:A2/100/100/100)");
    assert.equal(percentAsDivision("A1:A2:B3%%%"), "(A1:A2:B3/100/100/100)");
    assert.equal(percentAsDivision("(A1):(B2)%%"), "((A1):(B2)/100/100)");
    assert.equal(percentAsDivision("S!A1:B2%%"), "(S!A1:B2/100/100)");
    assert.equal(percentAsDivision("'My Sheet'!A:A%%"), "('My Sheet'!A:A/100/100)");
  });

  it("keeps a bracket per % for a range chain of any other shape", () => {
    assert.equal(percentAsDivision(":1%%"), "((:1/100)/100)");
    assert.equal(percentAsDivision(":1%%%%"), "((((:1/100)/100)/100)/100)");
    assert.equal(percentAsDivision("(A1):(3)%%"), "(((A1):(3)/100)/100)");
    assert.equal(percentAsDivision("INDEX(A1:B2,1,0):A2%%"), "((INDEX(A1:B2,1,0):A2/100)/100)");
    assert.equal(percentAsDivision("SUM(:1)%%"), "((SUM(:1)/100)/100)");
    assert.equal(percentAsDivision("A1::B2%%"), "((A1::B2/100)/100)");
    assert.equal(percentAsDivision("A2:%%"), "((A2:/100)/100)");
    assert.equal(percentAsDivision("SUM(A2:)%%"), "((SUM(A2:)/100)/100)");
    assert.equal(percentAsDivision("SUM(1,:A2)%%"), "((SUM(1,:A2)/100)/100)");
    assert.equal(percentAsDivision("SUM(1, :A2)%%"), "((SUM(1, :A2)/100)/100)");
    assert.equal(percentAsDivision("SUM(A2: ,1)%%"), "((SUM(A2: ,1)/100)/100)");
    assert.equal(percentAsDivision("SUM(A1::B2)%%"), "((SUM(A1::B2)/100)/100)");
    assert.equal(percentAsDivision("SUM(A1 :A2)%%"), "((SUM(A1 :A2)/100)/100)");
    assert.equal(percentAsDivision("SUM(1+:A2)%%"), "((SUM(1+:A2)/100)/100)");
    assert.equal(percentAsDivision("SUM(A1:B2,A2:)%%"), "((SUM(A1:B2,A2:)/100)/100)");
    assert.equal(percentAsDivision("SUM(A2:,A1:B2)%%"), "((SUM(A2:,A1:B2)/100)/100)");
  });

  it("decides a run at its first %, from the operand there", () => {
    assert.equal(percentAsDivision("(:1/100)%%"), "(((:1/100)/100)/100)");
    assert.equal(percentAsDivision("A1:A2% %%"), "((A1:A2/100)/100/100)");
    assert.equal(percentAsDivision("A1:#N/A%%%"), "((A1:(#N/A/100)/100)/100)");
    assert.equal(percentAsDivision('SUM("a:","(:")%%'), '(SUM("a:","(:")/100/100)');
  });
});

describe("a % run on a range's answer", () => {
  it("answers a run of thousands, which overflowed the stack", () => {
    assert.deepEqual(valuesOn([{ name: "S", data: [[1], [2]] }], [`=SUM(S!A1:A2)${percents(LONG_RUN)}`, `=1+SUM(S!A1:A2)${percents(LONG_RUN)}`]), [0, 1]);
    assert.deepEqual(spilledBlockBeside(`=A1:A2${percents(LONG_RUN)}`, [[1], [2]]), [[0], [0]]);
    assert.deepEqual(spilledBlockBeside(`=(A1:A2+1/100)${percents(LONG_RUN)}`, [[1], [2]]), [[0], [0]]);
    assert.deepEqual(
      spilledBlockBeside(`=A1:A2:B2${percents(LONG_RUN)}`, [
        [1, 2],
        [3, 4],
      ]),
      [
        [0, 0],
        [0, 0],
      ],
    );
  });

  it("divides each cell of the range once per %, left to right, each error in its place", () => {
    const rows = [
      ["=1/0", "=NA()"],
      [7, "=SQRT(-1)"],
    ];
    assert.deepEqual(spilledBlockBeside("=A1:A2%%", rows), [["#DIV/0!"], [0.0007000000000000001]]);
    assert.deepEqual(spilledBlockBeside("=(A1:A2+1/100)%%", rows), [["#DIV/0!"], [0.0007009999999999999]]);
    assert.deepEqual(spilledBlockBeside("=A1:A2:B2%%", rows), [
      ["#DIV/0!", "#N/A"],
      [0.0007000000000000001, "#NUM!"],
    ]);
    assert.deepEqual(spilledBlockBeside("=A1:A2%%+B1:B2", rows), [["#DIV/0!"], ["#NUM!"]]);
    assert.deepEqual(spilledBlockBeside("=B1:B2+A1:A2%%", rows), [["#N/A"], ["#NUM!"]]);
    assert.deepEqual(spilledBlockBeside("=SUM(A2:A2)%%", rows), [[0.0007000000000000001]]);
  });
});

describe("a % run on a deep left-nested chain", () => {
  // In a child stopped at a deadline: a synchronous rewrite holds the event loop, so no timer here could stop it.
  it("reads the chain with one memo of its groups, far within a deadline", () => {
    const child = spawnSync(process.execPath, ["--import", "tsx", RUN_CHILD, String(DEEP_NESTING)], { encoding: "utf8", timeout: DEEP_TIMEOUT_MS });
    assert.equal(child.error, undefined, `the rewrite did not finish within ${DEEP_TIMEOUT_MS} ms`);
    const nested = Array.from({ length: DEEP_NESTING }).reduce<string>((inner) => `(${inner}):A2`, "A1");
    assert.equal(child.stdout, `(${nested}/100/100)`);
  });
});
