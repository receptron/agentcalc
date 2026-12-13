// The infinity words a bound or a limit may be written as, looked up by own key only.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { infiniteWord } from "../../src/engine/functions/infinite-words.ts";

describe("infiniteWord", () => {
  it('reads "inf", "+inf" and "-inf" in any case and spacing', () => {
    [
      ["inf", Infinity],
      ["INF", Infinity],
      [" Inf ", Infinity],
      ["+inf", Infinity],
      ["+INF", Infinity],
      ["-inf", -Infinity],
      ["\t-Inf\n", -Infinity],
    ].forEach(([text, expected]) => assert.equal(infiniteWord(String(text)), expected, String(text)));
  });

  it("finds nothing for any other text, an inherited property name included", () => {
    ["", " ", "infinity", "in f", "--inf", "+-inf", "1E+308", "constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"].forEach((text) =>
      assert.equal(infiniteWord(text), undefined, text),
    );
  });
});
