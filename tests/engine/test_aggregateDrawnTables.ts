// AGGREGATE's reference form (functions 1–13) takes each argument that draws as the same arguments bound by LET do:
// calculated once, in written order, ahead of the references and of a refusal (#196).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 30;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers beside the draw a RAND() after it takes; an error answers alone. */
function measured(formula: string): [string, number] {
  const written = String(answer(`=${formula}&"${SEPARATOR}"&RAND()`));
  const at = written.lastIndexOf(SEPARATOR);
  return [written.slice(0, at), FIRST_DRAWS.indexOf(written.slice(at + 1))];
}

const FUNCTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
const OPTIONS = [0, 3, 4, 6];
const DRAWN = ["RANDARRAY(2)", "RANDARRAY(1,1)", "SEQUENCE(3)*RAND()", "RAND()", "RANDARRAY(2)/{1,0}", 'IF(RANDARRAY(2)>0.5,"t",1)', "TAKE(RANDARRAY(3),2)"];

/** Each call shape with a drawn argument `x`, beside the same call with its drawn arguments bound by LET. */
const shapesOf = (call: string, x: string): [string, string][] => [
  [`AGGREGATE(${call},${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1:A4,${x})`, `LET(a,${x},AGGREGATE(${call},A1:A4,a))`],
  [`AGGREGATE(${call},${x},RANDARRAY(2))`, `LET(a,${x},b,RANDARRAY(2),AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1,A1,${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},A1,A1,a,b))`],
];

/** The spill grid of a sheet holding `formula` in A1, SEQUENCE(2) in C1 and SEQUENCE(1,2,10) in B2. */
function spillsBeside(formula: string): unknown[][] {
  const [sheet] = calculateWorkbook([
    {
      name: "S",
      data: [
        [{ v: formula }, {}, { v: "=SEQUENCE(2)" }],
        [{}, { v: "=SEQUENCE(1,2,10)" }, {}],
      ],
    },
  ]);
  assert.ok(sheet, "the sheet is calculated");
  return sheet.data.slice(0, 2).map((cells) => cells.slice(0, 3));
}

/** What `formula` answers with a workbook function K answering 10, 20, … on each call, and how often K was called. */
function withWorkbookDraw(formula: string): [unknown, number] {
  const calls = { count: 0 };
  const drawing: FunctionDefinition = { name: "K", minArgs: 0, maxArgs: 1, handler: () => (calls.count += 1) * K_STEP };
  return [functionRegistry.withOverlay(new Map([["K", drawing]]), () => answer(formula)), calls.count];
}

const K_STEP = 10;

describe("AGGREGATE's reference form over drawn arguments", () => {
  it("answers and draws as the arguments bound by LET", () => {
    FUNCTIONS.forEach((fn) =>
      OPTIONS.forEach((options) =>
        DRAWN.forEach((x) => shapesOf(`${fn},${options}`, x).forEach(([formula, bound]) => assert.deepEqual(measured(formula), measured(bound), formula))),
      ),
    );
  });

  it("draws an argument ahead of a refusal, and a negative value too small to write as a decimal reads back", () => {
    [
      ["AGGREGATE(9,6,1,RANDARRAY(2))", "LET(a,RANDARRAY(2),AGGREGATE(9,6,1,a))"],
      ["AGGREGATE(2,6,A1,RANDARRAY(1)*0-EXP(-720))", "LET(a,RANDARRAY(1)*0-EXP(-720),AGGREGATE(2,6,A1,a))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(measured(`IFERROR(${formula},"E")`), measured(`IFERROR(${bound},"E")`), formula));
  });

  it("reads a drawn argument ahead of a reference beside it, so the spill it reads first keeps its cells", () => {
    ["RAND()", "NOW()"].forEach((draw) =>
      assert.deepEqual(spillsBeside(`=AGGREGATE(9,6,C1,HSTACK(B2+0*${draw}))`), spillsBeside(`=LET(a,HSTACK(B2+0*${draw}),AGGREGATE(9,6,C1,a))`), draw),
    );
  });

  it("calls a workbook function in an argument once, as bound by LET", () => {
    [
      ["=AGGREGATE(9,4,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,4,A1:A4,k))"],
      ["=AGGREGATE(9,6,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,6,A1:A4,k))"],
      ["=AGGREGATE(9,6,A1:A4,A1:A4,K())", "=LET(k,K(),AGGREGATE(9,6,A1:A4,A1:A4,k))"],
    ].forEach(([formula = "", bound = ""]) => assert.deepEqual(withWorkbookDraw(formula), withWorkbookDraw(bound), formula));
    assert.deepEqual(withWorkbookDraw("=AGGREGATE(9,6,K(),K())"), [K_STEP + 2 * K_STEP, 2]);
  });

  it("keeps the answers of arguments that draw nothing", () => {
    assert.equal(answer("=AGGREGATE(9,4,SEQUENCE(3),SEQUENCE(3))"), 12);
    assert.equal(answer("=AGGREGATE(9,6,A1:A4,SEQUENCE(1,1))"), answer("=SUM(A1:A4)+1"));
    assert.equal(answer("=AGGREGATE(2,6,SEQUENCE(3)/{1;0;1})"), 2);
  });
});
