// HYPERLINK: the answers Excel recorded in formulon's oracle tests (libraz/formulon, Apache-2.0,
// tests/oracle/targets/mac-365-en_US/golden/{text,edge_args_batch1}.golden.json, Excel 365 for Mac).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { hyperlinkValue } from "../../src/engine/functions/hyperlink-math.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";

describe("answers Excel recorded", () => {
  it("each recorded formula", () =>
    expectAll([
      ['=HYPERLINK("http://example.com")', "http://example.com"],
      ['=HYPERLINK("http://example.com", "Click here")', "Click here"],
      ['=HYPERLINK("x", 42)', 42],
      ["=HYPERLINK(123)", "123"],
      ['=HYPERLINK("http://example.com", "")', ""],
      ["=HYPERLINK(TRUE)", "TRUE"],
      ['=INDEX(HYPERLINK({"http://example.com","http://example.com"}),2)', "http://example.com"],
    ]));
  it("a blank cell as the link is empty text", () => assert.equal(valueBelow([[1, ""]], "=HYPERLINK(B1)"), ""));
  it("an error as the link is the answer", () => assert.equal(valueBelow([[1, "=NA()"]], "=HYPERLINK(B1)"), "#N/A"));
});

describe("read left to right", () => {
  it("the link's error comes before a friendly name", () => assert.equal(formulaValue('=HYPERLINK(1/0, "go")'), "#DIV/0!"));
  it("a friendly name's error is the answer", () => assert.equal(formulaValue('=HYPERLINK("x", NA())'), "#N/A"));
  it("one friendly name for each link of an array", () => assert.equal(formulaValue('=INDEX(HYPERLINK("x",{"a","b"}),2)'), "b"));
  it("one or two arguments", () => assert.equal(formulaValue("=HYPERLINK()"), "#ERROR!"));
});

describe("hyperlinkValue", () => {
  it("the friendly name, whatever it is", () => {
    assert.equal(hyperlinkValue("u", "name"), "name");
    assert.equal(hyperlinkValue("u", 0), 0);
    assert.equal(hyperlinkValue("u", false), false);
    assert.equal(hyperlinkValue("u", ""), "");
  });
  it("the link's text without one", () => assert.equal(hyperlinkValue("u", undefined), "u"));
});
