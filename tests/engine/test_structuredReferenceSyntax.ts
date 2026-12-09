// The bracketed part of a structured reference, read as Excel's grammar writes it (Microsoft's "Using structured
// references with Excel tables", and the forms IronCalc's lexer tests read).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readSpecifierAt, specifierOf } from "../../src/engine/structuredReferenceSyntax.ts";

const column = (name: string) => ({ first: name, last: name });

describe("a structured reference's specifier", () => {
  it("reads a column, a column with spaces in double brackets, and a column span", () => {
    assert.deepEqual(specifierOf("Amount"), { items: [], columns: column("Amount") });
    assert.deepEqual(specifierOf("[First Month]"), { items: [], columns: column("First Month") });
    assert.deepEqual(specifierOf("[Jan]:[Dec]"), { items: [], columns: { first: "Jan", last: "Dec" } });
    assert.deepEqual(specifierOf("[Jan] : [Dec]"), { items: [], columns: { first: "Jan", last: "Dec" } });
  });

  it("reads each special item in any case, and nothing as the data rows", () => {
    assert.deepEqual(specifierOf(""), { items: [], columns: null });
    ["#All", "#Data", "#Headers", "#Totals", "#This Row"].forEach((item) => {
      assert.deepEqual(specifierOf(item), { items: [item], columns: null }, item);
      assert.deepEqual(specifierOf(item.toLowerCase()), { items: [item], columns: null }, item);
      assert.deepEqual(specifierOf(`[${item}]`), { items: [item], columns: null }, item);
    });
  });

  it("reads items before a column, and only the two pairs Excel accepts", () => {
    assert.deepEqual(specifierOf("[#Totals],[Amount]"), { items: ["#Totals"], columns: column("Amount") });
    assert.deepEqual(specifierOf("[#Headers], [#Data], [Amount]"), { items: ["#Headers", "#Data"], columns: column("Amount") });
    assert.deepEqual(specifierOf("[#Data],[#Totals],[Jan]:[Dec]"), { items: ["#Data", "#Totals"], columns: { first: "Jan", last: "Dec" } });
    assert.deepEqual(specifierOf("[#This Row], [Jan]:[Dec]"), { items: ["#This Row"], columns: { first: "Jan", last: "Dec" } });
    assert.equal(specifierOf("[#Headers],[#Totals],[Jan]"), null);
    assert.equal(specifierOf("[#Data],[#Headers]"), null);
    assert.equal(specifierOf("[Amount],[#Totals]"), null);
    assert.equal(specifierOf("[A],[B]"), null);
  });

  it("reads @ as this row: the whole row, a column, or a span", () => {
    assert.deepEqual(specifierOf("@"), { items: ["#This Row"], columns: null });
    assert.deepEqual(specifierOf("@Amount"), { items: ["#This Row"], columns: column("Amount") });
    assert.deepEqual(specifierOf("@[First Month]"), { items: ["#This Row"], columns: column("First Month") });
    assert.deepEqual(specifierOf("@[Jan]:[Dec]"), { items: ["#This Row"], columns: { first: "Jan", last: "Dec" } });
  });

  it("takes ' off the character it escapes", () => {
    assert.deepEqual(specifierOf("[Q'#1]"), { items: [], columns: column("Q#1") });
    assert.deepEqual(specifierOf("Price'[USD']"), { items: [], columns: column("Price[USD]") });
    assert.deepEqual(specifierOf("[It''s]"), { items: [], columns: column("It's") });
  });

  it("refuses an unknown item and an unclosed bracket", () => {
    assert.equal(specifierOf("#Total"), null);
    assert.equal(specifierOf("[#Rows]"), null);
    assert.equal(readSpecifierAt("T[[Amount]", 1), null);
    assert.equal(readSpecifierAt("T[Amount", 1), null);
  });

  it("ends just past its closing bracket", () => {
    assert.equal(readSpecifierAt("T[[#Totals],[A]]+1", 1)?.end, "T[[#Totals],[A]]".length);
    assert.equal(readSpecifierAt("T[A']]*2", 1)?.end, "T[A']]".length);
  });
});
