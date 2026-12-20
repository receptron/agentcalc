// Which reference calls wait for the argument holding them to be read (heldReferenceCalls.ts): beside a choosing call
// every held call, elsewhere only one that may answer anew in an argument decided unread.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { leftUntilRead, readsAlikeAhead } from "../../src/engine/heldReferenceCalls.ts";

const FLAGS = [false, true];
const isBuiltIn = (name: string): boolean => ["SUM", "RAND", "NOW", "OFFSET", "XLOOKUP", "FILTER"].includes(name.toUpperCase());

describe("leftUntilRead", () => {
  it("waits only in an argument read when needed, beside a choosing call or for a call answering anew in one decided unread", () => {
    FLAGS.forEach((inArgumentReadWhenNeeded) =>
      FLAGS.forEach((formulaNamesChoice) =>
        FLAGS.forEach((callAnswersAlike) =>
          FLAGS.forEach((unread) => {
            const place = { inArgumentReadWhenNeeded, formulaNamesChoice, callAnswersAlike, argumentUnread: () => unread };
            const expected = inArgumentReadWhenNeeded && (formulaNamesChoice || (!callAnswersAlike && unread));
            assert.equal(leftUntilRead(place), expected, JSON.stringify({ inArgumentReadWhenNeeded, formulaNamesChoice, callAnswersAlike, unread }));
          }),
        ),
      ),
    );
  });

  it("decides whether the argument is read only for a call answering anew in a formula naming no choosing call", () => {
    const asked: boolean[] = [];
    const argumentUnread = (): boolean => {
      asked.push(true);
      return true;
    };
    leftUntilRead({ inArgumentReadWhenNeeded: false, formulaNamesChoice: false, callAnswersAlike: false, argumentUnread });
    leftUntilRead({ inArgumentReadWhenNeeded: true, formulaNamesChoice: true, callAnswersAlike: false, argumentUnread });
    leftUntilRead({ inArgumentReadWhenNeeded: true, formulaNamesChoice: false, callAnswersAlike: true, argumentUnread });
    assert.equal(asked.length, 0);
    leftUntilRead({ inArgumentReadWhenNeeded: true, formulaNamesChoice: false, callAnswersAlike: false, argumentUnread });
    assert.equal(asked.length, 1);
  });
});

describe("readsAlikeAhead", () => {
  it("passes over the arguments a call reads only when needed", () => {
    assert.equal(readsAlikeAhead("XLOOKUP", ["1", "A1:A2", "A1:A2", "RAND()"], isBuiltIn), true);
    assert.equal(readsAlikeAhead("FILTER", ["A1:A2", "A1:A2>0", "OFFSET(A1,RAND(),0)"], isBuiltIn), true);
    assert.equal(readsAlikeAhead("ISOMITTED", ["OFFSET(A1,RAND(),0)"], isBuiltIn), true);
    assert.equal(readsAlikeAhead("XLOOKUP", ["SUM(1)", "A1:A2", "A1:A2"], isBuiltIn), true);
  });

  it("refuses a draw, the clock or a function not built in among the arguments it reads", () => {
    [
      ["XLOOKUP", ["RAND()", "A1:A2", "A1:A2", "1"]],
      ["XLOOKUP", ["1", "A1:A2", "A1:A2", "1", "NOW()*0"]],
      ["FILTER", ["A1:A2", "A1:A2>RAND()", "1"]],
      ["XLOOKUP", ["MYFUNC(1)", "A1:A2", "A1:A2", "1"]],
      ["SUM", ["RAND()"]],
    ].forEach(([name, args]) => assert.equal(readsAlikeAhead(String(name), [...args], isBuiltIn), false, `${String(name)}(${String(args)})`));
  });

  it("reads a call with no arguments as alike", () => {
    assert.equal(readsAlikeAhead("XLOOKUP", [], isBuiltIn), true);
  });
});
