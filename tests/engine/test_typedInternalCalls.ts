// A call a formula types to one of the engine's own functions answers as a call of an unknown name does: #NAME?
// where it is evaluated (Excel has none of them); the name typed alone answers as an unknown name does. Checked on the pure rule in both directions, on formulas, and
// over generated formulas against the same formula calling a name no function has. Rerun with TYPED_INTERNAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTypedInternalNamesUnknown } from "../../src/engine/typedInternalCalls.ts";
import { ENGINE_NAMES, isEngineName } from "../../src/engine/boundNames.ts";
import { calculateSheet, errorCodeOf } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const answerOf = (value: CellValue): unknown => errorCodeOf(value) ?? value;
const answer = (formula: string): unknown => answerOf(formulaValue(formula));
const rule = (body: string): string => withTypedInternalNamesUnknown(body, isEngineName);

describe("withTypedInternalNamesUnknown", () => {
  it("writes every call of an engine name, in any case, wherever it is, as #NAME?, its arguments dropped", () => {
    assert.equal(rule("ARRAY.BLANK()"), "#NAME?");
    assert.equal(rule("1+lambda.omitted()"), "1+#NAME?");
    assert.equal(rule("IF(A1,LET.VALUE(1),Lambda.Called(2))"), "IF(A1,#NAME?,#NAME?)");
    assert.equal(rule("LAMBDA.APPLY(LAMBDA(x,(x)),SUM(1,(2)))&ARRAY.BLANK()"), "#NAME?&#NAME?");
    assert.equal(rule('LET.VALUE(")")+1'), "#NAME?+1");
    assert.equal(rule("LAMBDA.APPLY (LAMBDA(x,x+1),2)+1"), "#NAME?+1");
    assert.equal(rule("IFERROR( ARRAY.BLANK ( 1 ), 5 )"), "IFERROR( #NAME?, 5 )");
    assert.equal(rule("ARRAY.BLANK\n\t(1)"), "#NAME?");
  });

  it("drops the rest of a formula whose call is never closed", () => {
    assert.equal(rule("1+LET.VALUE(1"), "1+#NAME?");
  });

  it("writes an engine name typed alone, in any case, as #NAME?, the rest kept", () => {
    assert.equal(rule('ARRAY.BLANK&"x"'), '#NAME?&"x"');
    assert.equal(rule("MAP({1,2},LET.VALUE)"), "MAP({1,2},#NAME?)");
    assert.equal(rule("LET(f, lambda.apply ,f(1))"), "LET(f, #NAME? ,f(1))");
    assert.equal(rule("A1:LAMBDA.CALLED"), "A1:#NAME?");
    assert.equal(rule("LAMBDA.OMITTED"), "#NAME?");
  });

  it("leaves an engine name that names a sheet, a name on a sheet, or a table column", () => {
    ["LET.VALUE!A1", "Sheet1!LET.VALUE", "Sheet1! LET.VALUE", "T[LET.VALUE]", "LET.VALUE[A1]", "LET.VALUE !A1"].forEach((body) =>
      assert.equal(rule(body), body, body),
    );
  });

  it("drops a call of an engine name whatever stands before it", () => {
    assert.equal(rule("Sheet1!LET.VALUE(1)"), "Sheet1!#NAME?");
  });

  it("leaves a formula without an engine name as written: other functions, text and names", () => {
    ["1+2", "SUM(A1:A3)", '"ARRAY.BLANK()"', '"a""LET.VALUE(1)"', "FOO.BAR()", "LAMBDA(x,x)(1)", "ARRAY.BLANKS()", "MY.ARRAY.BLANK()", ""].forEach((body) =>
      assert.equal(rule(body), body, body),
    );
  });

  it("relies on every engine name holding a `.`, as its shortcut for formulas without one does", () => {
    ENGINE_NAMES.forEach((name) => assert.ok(name.includes("."), name));
  });

  it("rewrites nothing the predicate refuses", () => {
    const body = 'SUM(A1, B.C, "D.E()") + F.G (1)';
    assert.equal(
      withTypedInternalNamesUnknown(body, () => false),
      body,
    );
    assert.equal(
      withTypedInternalNamesUnknown(body, (name) => name === "F.G"),
      'SUM(A1, B.C, "D.E()") + #NAME?',
    );
    assert.equal(
      withTypedInternalNamesUnknown(body, (name) => name === "B.C"),
      'SUM(A1, #NAME?, "D.E()") + F.G (1)',
    );
  });
});

describe("isEngineName", () => {
  it("accepts the engine's own call names in any case", () => {
    [...ENGINE_NAMES, "array.blank", "Lambda.Apply"].forEach((name) => assert.equal(isEngineName(name), true, name));
  });

  it("refuses every other name", () => {
    ["SUM", "LAMBDA", "LET", "ARRAY", "ARRAY.BLANK()", "Z.EXPLAIN.PARTS", "FOO.BAR", ""].forEach((name) => assert.equal(isEngineName(name), false, name));
  });
});

describe("a typed engine call in a formula", () => {
  it("answers #NAME?, as Excel does for a name no function has", () => {
    [
      "=ARRAY.BLANK()",
      "=LAMBDA.OMITTED()",
      "=LAMBDA.APPLY(LAMBDA(x,x+1),2)",
      "=LET.VALUE(1)",
      "=LAMBDA.CALLED(1)",
      "=array.blank()",
      "=1+ARRAY.BLANK()",
      "=LET(x,1+1,x)+LET.VALUE(1)",
    ].forEach((formula) => assert.equal(answer(formula), "#NAME?", formula));
  });

  it("is caught and skipped as any #NAME? is", () => {
    assert.equal(answer("=IFERROR(ARRAY.BLANK(),5)"), 5);
    assert.equal(answer("=IF(TRUE,1,LAMBDA.OMITTED())"), 1);
    assert.equal(answer("=ISERROR(LAMBDA.APPLY(LAMBDA(x,x),1))"), true);
    assert.equal(answer("=ERROR.TYPE(LET.VALUE(1))"), 5);
    assert.equal(answer("=LET(ARRAY.BLANK_,LAMBDA(x,x),ARRAY.BLANK(1))"), "#NAME?");
  });

  it("leaves the engine's own use of these calls working", () => {
    assert.equal(answer("=LET(f,LAMBDA(a,[b],ISOMITTED(b)),f(1))"), true);
    assert.equal(answer("=LET(twice,LAMBDA(g,x,g(g(x))),twice(LAMBDA(v,v+1),3))"), 5);
    assert.equal(answer('=LET(s,"a""b",s)'), 'a"b');
    assert.equal(answer("=SUM(MAP({1,2,3},LAMBDA(v,v*2)))"), 12);
    assert.equal(answer("=LET(x,5,x(1))"), "#VALUE!");
    assert.equal(valueBelow([[1], [""], [3]], "=ROWS(FILTER(A1:A3,ISBLANK(A1:A3)))"), 1);
    assert.equal(valueBelow([[1], [""], [3]], '=INDEX(A1:A3,{2})&"x"'), "x");
    assert.equal(answer('="ARRAY.BLANK()"'), "ARRAY.BLANK()");
  });
});

const baseSeed = Number(process.env["TYPED_INTERNAL_SEED"] ?? Date.now() % 1_000_000);
const FORMULAS = 300;
const UNKNOWN_NAME = "NO.SUCH";
/** The unknown-name formula's column: past what the typed one spills ({1,2} is two columns wide). */
const UNKNOWN_COLUMN = 3;

const casings: readonly ((name: string) => string)[] = [(name) => name, (name) => name.toLowerCase(), (name) => name[0] + name.slice(1).toLowerCase()];
const argumentLists = ["", "1", '"a"', "LAMBDA(x,x+1),2", "A1", "1,2", " 1 "];
const called = (name: string, args: string): string => `${name}(${args})`;
const alone = (name: string): string => name;
/** With a space before the bracket the call is still dropped whole, so it answers as an unknown call does. */
const spellings: readonly ((name: string, args: string) => string)[] = [called, (name, args) => `${name} (${args})`, alone];
const surroundings: readonly ((call: string) => string)[] = [
  (call) => `=${call}`,
  (call) => `=IFERROR(${call},7)`,
  (call) => `=IF(TRUE,1,${call})`,
  (call) => `=IF(FALSE,1,${call})`,
  (call) => `=ISERROR(${call})`,
  (call) => `=SUM(1,${call})`,
  (call) => `="a"&${call}`,
  (call) => `=LET(v,${call},v)`,
  (call) => `=MAP({1,2},LAMBDA(v,${call}))`,
  (call) => `=IFNA(${call},"na")`,
  (call) => `=CHOOSE(2,1,${call})`,
  (call) => `=MAP({1,2},${call})`,
  (call) => `=REDUCE(0,{1,2},${call})`,
  (call) => `=BYROW({1;2},${call})`,
  (call) => `=LET(f,${call},f(1))`,
  (call) => `=COUNTA(${call})`,
];

/** The unknown name's counterpart of a spelling: called alike, alone alike, and a spaced call as the whole call it drops to. */
const unknownSpelling = (spelt: (name: string, args: string) => string, args: string): string =>
  spelt === called || spelt === alone ? spelt(UNKNOWN_NAME, args) : `${UNKNOWN_NAME}()`;

/** A generated formula typing an engine name, called or alone, and the same formula typing a name no function has. */
function generatedPair(random: Random): [string, string] {
  const name = pick(random, casings)(pick(random, [...ENGINE_NAMES]));
  const args = pick(random, argumentLists);
  const spelt = pick(random, spellings);
  const surround = pick(random, surroundings);
  return [surround(spelt(name, args)), surround(unknownSpelling(spelt, args))];
}

describe(`generated formulas typing an engine name (seed ${baseSeed})`, () => {
  it("answer as the same formula typing an unknown name", () => {
    const random = seededRandom(baseSeed);
    const pairs = Array.from({ length: FORMULAS }, () => generatedPair(random));
    const data = pairs.map(([typed, unknown]) =>
      Array.from({ length: UNKNOWN_COLUMN + 1 }, (_, col) => ({ v: col === 0 ? typed : col === UNKNOWN_COLUMN ? unknown : "" })),
    );
    const calculated = calculateSheet({ name: "Sheet1", data }, undefined, { skipFormatting: true }).data;
    pairs.forEach(([typed], row) => {
      const [typedCell, unknownCell] = [calculated[row]?.[0], calculated[row]?.[UNKNOWN_COLUMN]];
      assert.deepEqual(answerOf(typedCell ?? ""), answerOf(unknownCell ?? ""), `seed ${baseSeed}: ${typed}`);
    });
  });
});

describe("an engine name typed alone in a formula", () => {
  it("answers as an unknown name does, passed as a function or not", () => {
    ENGINE_NAMES.forEach((name) => {
      ["=MAP({1,2},NAME)", "=BYROW({1;2},NAME)", "=REDUCE(0,{1,2},NAME)", "=LET(f,NAME,f(1))", "=NAME", "=ISERROR(NAME)"].forEach((form) =>
        assert.deepEqual(answer(form.replace("NAME", name)), answer(form.replace("NAME", UNKNOWN_NAME)), form.replace("NAME", name)),
      );
    });
  });

  it("answers #VALUE! where MAP takes it as its function, as for an unknown name", () => {
    assert.equal(answer("=MAP({1,2},LET.VALUE)"), "#VALUE!");
    assert.equal(answer("=BYROW({1;2},LAMBDA.APPLY)"), "#VALUE!");
    assert.equal(answer("=LET(f,LET.VALUE,f(1))"), "#NAME?");
  });
});
