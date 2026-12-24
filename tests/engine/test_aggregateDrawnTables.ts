// AGGREGATE's reference form (functions 1–13) takes each drawn table argument as the same arguments bound by LET do:
// written twice, the fourth argument, and a draw that answers one cell (#196).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 30;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, an error as "E", and how many draws it takes before a RAND() after it. */
function measured(formula: string): [string, number] {
  const written = String(answer(`=IFERROR(${formula},"E")&"${SEPARATOR}"&RAND()`));
  const at = written.lastIndexOf(SEPARATOR);
  return [written.slice(0, at), FIRST_DRAWS.indexOf(written.slice(at + 1))];
}

const FUNCTIONS = [1, 2, 3, 4, 9, 12];
const OPTIONS = [3, 4, 6, 7];
const DRAWN = ["RANDARRAY(2)", "RANDARRAY(1,1)", "SEQUENCE(3)*RAND()", "RANDARRAY(3)"];

/** Each call shape with a drawn table `x`, beside the same call with its drawn arguments bound by LET. */
const shapesOf = (call: string, x: string): [string, string][] => [
  [`AGGREGATE(${call},${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1:A4,${x})`, `LET(a,${x},AGGREGATE(${call},A1:A4,a))`],
  [`AGGREGATE(${call},${x},RANDARRAY(2))`, `LET(a,${x},b,RANDARRAY(2),AGGREGATE(${call},a,b))`],
  [`AGGREGATE(${call},A1,A1,${x},${x})`, `LET(a,${x},b,${x},AGGREGATE(${call},A1,A1,a,b))`],
];

describe("AGGREGATE's reference form over drawn tables", () => {
  it("answers and draws as the arguments bound by LET", () => {
    FUNCTIONS.forEach((fn) =>
      OPTIONS.forEach((options) =>
        DRAWN.forEach((x) => shapesOf(`${fn},${options}`, x).forEach(([formula, bound]) => assert.deepEqual(measured(formula), measured(bound), formula))),
      ),
    );
  });

  it("reads a drawn table written twice as two draws, in written order", () => {
    assert.deepEqual(measured("AGGREGATE(9,4,RANDARRAY(2),RANDARRAY(2))")[1], 2);
    assert.deepEqual(measured("AGGREGATE(9,6,A1,A1,RANDARRAY(1,1),RANDARRAY(1,1))")[1], 2);
  });

  it("keeps the answers of arguments that draw nothing", () => {
    assert.equal(answer("=AGGREGATE(9,4,SEQUENCE(3),SEQUENCE(3))"), 12);
    assert.equal(answer("=AGGREGATE(9,6,A1:A4,SEQUENCE(1,1))"), answer("=SUM(A1:A4)+1"));
    assert.equal(answer("=AGGREGATE(2,6,SEQUENCE(3)/{1;0;1})"), 2);
  });
});
