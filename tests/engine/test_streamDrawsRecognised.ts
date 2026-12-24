// SAMPLE, RANDOM.DRAW and LHS draw from the sheet's random stream when their seed is left out, so an argument calling
// one is read once, as the same argument bound by LET (#228).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 40;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
function measured(formula: string): [unknown, number] {
  const written = String(answer(`=ISERROR(${formula})&"${SEPARATOR}"&RAND()`));
  const draw = FIRST_DRAWS.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
  assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
  return [answer(`=${formula}`), draw];
}

const STREAM_DRAWS = ["SAMPLE(A1:A10,3)", "LHS(1,3)", 'RANDOM.DRAW("normal",{0,1},3)', "SAMPLE({1;2;3;4;5},3)"];
// Each reads its argument where a reading ahead, a lookup or a range reader would read it again.
const READERS = [
  "XLOOKUP(1,A1:A3,$)",
  "ROWS($)",
  'SUMIF($,">0")',
  "SUM(TRIMRANGE($))",
  "SUM($)",
  "INDEX($,2)",
  "SUM(FILTER($,$>0))",
  "MATCH(1,$,0)",
  "COUNT(SORT($))",
  "AGGREGATE(9,6,$)",
];

/** `reader` with `draw` written at each `$`, beside the same with each written place bound by its own LET name. */
function withAndBound(reader: string, draw: string): [string, string] {
  const places = reader.split("$").length - 1;
  const names = Array.from({ length: places }, (_, index) => `v_${index + 1}`);
  const bound = { next: 0 };
  const body = reader.replace(/\$/g, () => names[bound.next++] ?? "");
  return [reader.replaceAll("$", draw), `LET(${names.map((name) => `${name},${draw}`).join(",")},${body})`];
}

describe("a stream draw in an argument", () => {
  it("answers and draws as the argument bound by LET", () => {
    READERS.forEach((reader) =>
      STREAM_DRAWS.forEach((draw) => {
        const [formula, bound] = withAndBound(reader, draw);
        assert.deepEqual(measured(formula), measured(bound), formula);
      }),
    );
  });

  it("is read once by TRIMRANGE, whose result a call indexes", () => {
    const sample = "SAMPLE({1;2;3;4;5},2)";
    assert.deepEqual(measured(`INDEX(TRIMRANGE(${sample}),2)`), measured(`LET(t,${sample},INDEX(TRIMRANGE(t),2))`));
    assert.deepEqual(measured(`ROWS(TRIMRANGE(${sample}))`), measured(`LET(t,${sample},ROWS(TRIMRANGE(t)))`));
  });

  it("answers as before with a seed given, which draws nothing", () => {
    assert.deepEqual(measured("ROWS(SAMPLE(A1:A10,3,FALSE,7))"), [3, 0]);
    assert.deepEqual(measured("SUM(LHS(1,3,7))"), measured("LET(t,LHS(1,3,7),SUM(t))"));
  });
});
