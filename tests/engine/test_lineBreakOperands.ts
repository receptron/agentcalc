// Text holding a line break, inside an expression (#218): `renderOperand` escaped quotes and
// backslashes but not a line break, which a JS string literal cannot hold, so `=A1&"z"` over a
// multi-line cell was #ERROR!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renderOperand } from "../../src/engine/expressionText.ts";
import { valueBelow } from "./formulaAnswers.ts";

// Every character a JS string literal cannot hold raw, beside the ones it must escape anyway.
const AWKWARD = ["\n", "\r", "\r\n", " ", " ", '"', "\\", "'", "\t"];

describe("renderOperand", () => {
  it("renders text JS reads back as the same text", () => {
    AWKWARD.forEach((piece) => {
      const text = `a${piece}b${piece}`;
      assert.equal(new Function(`return ${renderOperand(text)}`)(), text, JSON.stringify(text));
    });
  });

  it("writes a line break as its escape, not raw", () => {
    assert.equal(renderOperand("a\nb"), '"a\\nb"');
    assert.equal(renderOperand("a\r\nb"), '"a\\r\\nb"');
  });
});

describe("a multi-line cell in an expression", () => {
  const texts = AWKWARD.map((piece) => `x${piece}y`);

  it("joins, measures and compares as its text", () => {
    texts.forEach((text) => {
      const rows = [[text, "z"]];
      assert.equal(valueBelow(rows, "=A1&B1"), `${text}z`, JSON.stringify(text));
      assert.equal(valueBelow(rows, "=LEN(B1&A1)"), text.length + 1, JSON.stringify(text));
      assert.equal(valueBelow(rows, "=A1=A1"), true, JSON.stringify(text));
      assert.equal(valueBelow(rows, '=IF(A1<>B1,"differ","same")'), "differ", JSON.stringify(text));
    });
  });

  it("goes through a function and back into the expression", () => {
    assert.equal(valueBelow([["a\nb"]], '=UPPER(A1)&"!"'), "A\nB!");
    assert.equal(valueBelow([["a\nb", "c"]], "=CONCATENATE(A1,B1)&A1"), "a\nbca\nb");
  });
});
