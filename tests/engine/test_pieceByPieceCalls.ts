// Whether a call read piece by piece (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA) holds a position of a
// formula, and whether an argument read only when needed does (heldBackPositions): a reference call there is resolved
// only when its piece is evaluated, one outside is resolved ahead. The generated check compares heldBackPositions with
// a reading of each position on its own. Rerun with HELD_BACK_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computesAnOffsetBase,
  heldBackPositions,
  holdersInFormulaAt,
  namesHandedAlone,
  readsOnlyWhenNeeded,
  insidePieceByPieceCall,
  namesPieceByPieceCall,
} from "../../src/engine/pieceByPieceCalls.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";

const insideAt = (formula: string, call: string): boolean => insidePieceByPieceCall(blankedLiterals(formula), formula.indexOf(call));

describe("insidePieceByPieceCall", () => {
  it("holds for a call inside any of them, at any depth and in any case", () => {
    ["IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH", "LET", "LAMBDA", "if", "Let"].forEach((name) => {
      assert.equal(insideAt(`${name}(x,OFFSET(A1,1,0))`, "OFFSET"), true, name);
      assert.equal(insideAt(`SUM(${name}(x,SUM(INDIRECT("A1"))))`, "INDIRECT"), true, name);
    });
    assert.equal(insideAt("IF( TRUE ,A1:OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(insideAt("IF (TRUE,OFFSET(A1,1,0))", "OFFSET"), true);
  });

  it("does not hold for a call that only holds one in its arguments, or stands beside one", () => {
    assert.equal(insideAt("ROWS(A1:OFFSET(A1,IF(TRUE,11),0))", "OFFSET"), false);
    assert.equal(insideAt("SUM(A1:INDEX(A1:A12,LET(y,2,y)))", "INDEX"), false);
    assert.equal(insideAt("IF(TRUE,1,2)+SUM(OFFSET(A1,0,0,2))", "OFFSET"), false);
    assert.equal(insideAt("SUM(IF(TRUE,1),OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt("OFFSET(A1,0,0)", "OFFSET"), false);
  });

  it("does not hold for a name that only ends in one, a name in a literal, or a bracket that groups", () => {
    assert.equal(insideAt("MYIF(1,OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt("NOTCHOOSE(1,OFFSET(A1,0,0))", "OFFSET"), false);
    assert.equal(insideAt('SUM("IF(",OFFSET(A1,0,0))', "OFFSET"), false);
    assert.equal(insideAt("(1+(OFFSET(A1,0,0)))", "OFFSET"), false);
  });

  it("does not hold at the start, past the end, or in empty text", () => {
    assert.equal(insidePieceByPieceCall("", 0), false);
    assert.equal(insidePieceByPieceCall("IF(1,2)", 0), false);
    assert.equal(insidePieceByPieceCall("IF(1,2)", "IF(1,2)".length), false);
    assert.equal(insidePieceByPieceCall("IF(1,", "IF(1,".length), true);
  });
});

const heldAt = (formula: string, piece: string): boolean | undefined => heldBackPositions(blankedLiterals(formula))[formula.indexOf(piece)];

describe("heldBackPositions", () => {
  it("holds every argument of a call read piece by piece and of a deferred LAMBDA call", () => {
    assert.equal(heldAt("IF(c,OFFSET(A1,1,0),2)", "OFFSET"), true);
    assert.equal(heldAt("SUM(1,IFS(c,X(1)))", "X("), true);
    assert.equal(heldAt("LAMBDA.APPLY(F,OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(heldAt("if (c,OFFSET(A1,1,0))", "OFFSET"), true);
  });

  it("holds ISOMITTED's argument, and counts an array constant's commas as its own", () => {
    assert.equal(heldAt("ISOMITTED(OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(heldAt("XLOOKUP(1,{1,2},{1,2},OFFSET(A1,1,0))", "OFFSET"), true);
    assert.equal(heldAt("SUM(FILTER({1,2},{TRUE,TRUE},OFFSET(A1,1,0)))", "OFFSET"), true);
    assert.equal(heldAt("XLOOKUP(1,{1,2,3,4},OFFSET(A1,1,0))", "OFFSET"), false);
  });

  it("holds only FILTER's if_empty and XLOOKUP's if_not_found of their arguments", () => {
    const formula = "FILTER(A0,B0,C0)+XLOOKUP(D0,E0,F0,G0,H0)";
    const held = ["A0", "B0", "C0", "D0", "E0", "F0", "G0", "H0"].map((piece) => heldAt(formula, piece));
    assert.deepEqual(held, [false, false, true, false, false, false, true, false]);
  });

  it("holds nothing outside such an argument: a call's own name, a group, a literal, a name ending in one", () => {
    assert.equal(heldAt("IF(c,1)+OFFSET(A1,1,0)", "OFFSET"), false);
    assert.equal(heldAt("OFFSET(A1,IF(c,1),0)", "OFFSET"), false);
    assert.equal(heldAt("(1,2)+OFFSET(A1,1,0)", "OFFSET"), false);
    assert.equal(heldAt('SUM("IF(",OFFSET(A1,1,0))', "OFFSET"), false);
    assert.equal(heldAt("MYIF(1,OFFSET(A1,1,0))", "OFFSET"), false);
    assert.equal(heldAt("NOTFILTER(1,2,OFFSET(A1,1,0))", "OFFSET"), false);
  });

  it("answers one position per unit, and none for empty or unbalanced text", () => {
    assert.deepEqual(heldBackPositions(""), []);
    assert.deepEqual(heldBackPositions(")IF("), [false, false, false, false]);
    assert.equal(heldBackPositions("IF(1,2)").length, "IF(1,2)".length);
  });
});

describe("namesPieceByPieceCall", () => {
  it("finds such a call anywhere, and nothing in a name that only contains one", () => {
    assert.equal(namesPieceByPieceCall("1+LET(x,1,x)"), true);
    assert.equal(namesPieceByPieceCall("SUM(A1:A3)"), false);
    assert.equal(namesPieceByPieceCall("IFERRORX(1)"), false);
  });
});

describe("computesAnOffsetBase", () => {
  it("finds a call anywhere in an OFFSET's reference, grouped or nested", () => {
    [
      "OFFSET(INDEX(1/0,1),0,0)",
      "SUM(OFFSET((IF(TRUE,A1)),0,0))",
      "OFFSET(A1:INDEX(A1:A3,2),0,0)",
      'OFFSET( INDIRECT("A1") ,1,0)',
      "offset(x.y(1),0,0)",
    ].forEach((text) => assert.equal(computesAnOffsetBase(text), true, text));
  });

  it("finds none in a written reference, a group, an array constant or another argument", () => {
    [
      "OFFSET(A1,IF(TRUE,1),0)",
      "OFFSET((A1),0,0)",
      "OFFSET({1,2},0,0)",
      "OFFSET(A1:B2,0,0,ROWS(A1:A3))",
      "NOTOFFSET(SUM(1),0)",
      "SUM(1)",
      "",
      "OFFSET(",
      ")OFFSET(A1)",
    ].forEach((text) => assert.equal(computesAnOffsetBase(text), false, text));
  });
});

describe("namesHandedAlone", () => {
  it("finds a name that is a whole argument, grouped or spaced", () => {
    assert.deepEqual(namesHandedAlone("MAP(A1:A2,RAND)"), ["RAND"]);
    assert.deepEqual(namesHandedAlone("REDUCE(1,{9}, (RANDBETWEEN) )"), ["RANDBETWEEN"]);
    assert.deepEqual(namesHandedAlone("LET(f,TICK,MAP(A1,f))"), ["f", "TICK", "A1", "f"]);
  });

  it("finds none in a call, a reference, a sheet name, a literal or an expression", () => {
    ["MAP(A1:A2,RAND())", "SUM(RAND!A1)", 'SUM("__")', "SUM(RAND+1)", "SUM(1)", "", "RAND", "SUM(", ")RAND,"].forEach((text) =>
      assert.deepEqual(namesHandedAlone(text), [], text),
    );
  });
});

/** namesHandedAlone's answer, read from each bracket's arguments split on their own. */
function handedByReading(text: string): string[] {
  const handed: string[] = [];
  [...text].forEach((char, at) => {
    if (char !== ")" && char !== "}" && char !== ",") return;
    const frames = openAt(text, at);
    const opened = frames.length === 0 ? -1 : lastOpenBefore(text, at);
    if (opened === -1) return;
    const argument = text.slice(Math.max(opened, lastSeparatorBefore(text, at, opened)) + 1, at).trim();
    if (/^[A-Za-z_][\w.]*$/.test(argument)) handed.push(argument);
  });
  return handed;
}

/** Where the bracket still open at `at` of `text` opened, or -1. */
function lastOpenBefore(text: string, at: number): number {
  const depth = { value: 0 };
  return (
    [...text.slice(0, at)]
      .map((char, index) => ({ char, index }))
      .reverse()
      .find(({ char }) => {
        if (char === ")" || char === "}") depth.value += 1;
        if ((char === "(" || char === "{") && depth.value === 0) return true;
        if (char === "(" || char === "{") depth.value -= 1;
        return false;
      })?.index ?? -1
  );
}

/** The last comma of the bracket opened at `opened` before `at`, or -1. */
const lastSeparatorBefore = (text: string, at: number, opened: number): number =>
  Math.max(
    -1,
    ...[...text.slice(opened + 1, at)].flatMap((char, index) =>
      char === "," && openAt(text, opened + 1 + index).length === openAt(text, at).length ? [opened + 1 + index] : [],
    ),
  );

/** computesAnOffsetBase's answer, read at each `(` from the text before it alone. */
const computesByReading = (text: string): boolean =>
  [...text].some(
    (char, at) =>
      char === "(" && CALL_NAME_BEFORE.test(text.slice(0, at)) && openAt(text, at).some(({ name, argument }) => name === "OFFSET" && argument === 0),
  );

const CALL_NAMES = ["IF", "LET", "SUM", "FILTER", "XLOOKUP", "OFFSET", "LAMBDA.APPLY", "IFNA", "ISOMITTED", "X1", ""];
const PIECES = ["A1", "1", ",", "(", ")", " ", "B$2", "{", "}"];

/** Random formula-like text: calls, groups, commas and operands, brackets sometimes left open or closed twice. */
function formulaText(random: Random): string {
  return Array.from({ length: 1 + Math.floor(random() * 24) }, () => (random() < 0.3 ? `${pick(random, CALL_NAMES)}(` : pick(random, PIECES))).join("");
}

const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;
const EVERY_ARGUMENT = ["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH", "LAMBDA.APPLY", "ISOMITTED"];
const LAZY_ARGUMENT: Readonly<Record<string, number>> = { FILTER: 2, XLOOKUP: 3 };

/** The brackets open at `at` of `text`, outermost first, each its call's name (`{` for an array constant), where it
 *  opens and which argument. */
function openAt(text: string, at: number): { name: string; open: number; argument: number }[] {
  const open: { name: string; open: number; argument: number }[] = [];
  [...text.slice(0, at)].forEach((char, index) => {
    const name = char === "{" ? "{" : (CALL_NAME_BEFORE.exec(text.slice(0, index))?.[1] ?? "").toUpperCase();
    if (char === "(" || char === "{") open.push({ name, open: index, argument: 0 });
    else if (char === ")" || char === "}") open.pop();
    else if (char === ",") open.splice(-1, 1, ...open.slice(-1).map((last) => ({ ...last, argument: last.argument + 1 })));
  });
  return open;
}

const holdsByReading = ({ name, argument }: { name: string; argument: number }): boolean => EVERY_ARGUMENT.includes(name) || LAZY_ARGUMENT[name] === argument;

/** heldBackPositions' answer at `at`, read from `text` before it alone. */
const heldByReading = (text: string, at: number): boolean => openAt(text, at).some(holdsByReading);

/** holdersInFormulaAt's answer at `at`, read from `text` before it alone: the outermost call, held by groups alone,
 *  when it reads that argument only when needed. */
function holderByReading(text: string, at: number): { name: string; open: number; argument: number }[] {
  const outermost = openAt(text, at).find(({ name }) => name !== "");
  return outermost !== undefined && (outermost.name === "ISOMITTED" || LAZY_ARGUMENT[outermost.name] === outermost.argument) ? [outermost] : [];
}

const TRIALS = 400;

describe("holdersInFormulaAt and readsOnlyWhenNeeded", () => {
  it("names the call standing in the formula whose argument read only when needed holds a position, once each", () => {
    const formula = "(XLOOKUP(1,A1:A2,A1:A2,FILTER(B1:B2,B1:B2>0,OFFSET(A1,RAND(),0))+OFFSET(A1,1,0)))";
    const xlookup = { name: "XLOOKUP", open: formula.indexOf("(", formula.indexOf("XLOOKUP")), argument: 3 };
    assert.deepEqual(holdersInFormulaAt(formula, [formula.indexOf("OFFSET"), formula.lastIndexOf("OFFSET")]), [xlookup]);
    assert.deepEqual(holdersInFormulaAt("ISOMITTED(OFFSET(A1,1,0))", ["ISOMITTED(".length]), [{ name: "ISOMITTED", open: "ISOMITTED".length, argument: 0 }]);
    const twice = "XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,1,0))+FILTER(A1:A2,A1:A2>0,OFFSET(A1,1,0))";
    assert.deepEqual(
      holdersInFormulaAt(twice, [twice.lastIndexOf("OFFSET"), twice.indexOf("OFFSET")]).map(({ name }) => name),
      ["XLOOKUP", "FILTER"],
    );
  });

  it("names none for a position no such argument holds, or one held inside another call", () => {
    [
      "XLOOKUP(OFFSET(A1,1,0),A1:A2,A1:A2,1)",
      "FILTER(A1:A2,OFFSET(A1,1,0)>0,1)",
      "SUM(OFFSET(A1,1,0))",
      "XLOOKUP(1,A1:A2,A1:A2,1,OFFSET(A1,1,0))",
      "SUM(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,1,0)))",
      "{XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,1,0))}",
    ].forEach((formula) => assert.deepEqual(holdersInFormulaAt(formula, [formula.indexOf("OFFSET")]), [], formula));
    assert.deepEqual(holdersInFormulaAt("IF(TRUE,1,OFFSET(A1,1,0))", ["IF(TRUE,1,".length]), []);
    assert.deepEqual(holdersInFormulaAt("", [0]), []);
    assert.deepEqual(holdersInFormulaAt(")XLOOKUP(", [9]), []);
    assert.deepEqual(holdersInFormulaAt("XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,1,0))", []), []);
  });

  it("tells which arguments a call reads only when needed", () => {
    assert.equal(readsOnlyWhenNeeded("XLOOKUP", 3), true);
    assert.equal(readsOnlyWhenNeeded("xlookup", 3), true);
    assert.equal(readsOnlyWhenNeeded("FILTER", 2), true);
    assert.equal(readsOnlyWhenNeeded("ISOMITTED", 0), true);
    assert.equal(readsOnlyWhenNeeded("IF", 1), true);
    [
      ["XLOOKUP", 0],
      ["XLOOKUP", 4],
      ["FILTER", 1],
      ["SUM", 0],
      ["", 0],
    ].forEach(([name, at]) => assert.equal(readsOnlyWhenNeeded(String(name), Number(at)), false, `${name} ${at}`));
  });
});

describe("generated: heldBackPositions", () => {
  const seed = Number(process.env["HELD_BACK_SEED"] ?? Date.now() % 1_000_000);
  it(`answers at each position as that position read on its own (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaText(random)).forEach((text) => {
      const held = heldBackPositions(text);
      held.forEach((isHeld, at) => assert.equal(isHeld, heldByReading(text, at), `seed ${seed}: ${JSON.stringify(text)} at ${at}`));
    });
  });

  it(`finds the call standing in the formula holding each position in an if_empty, if_not_found or ISOMITTED argument as that position read on its own (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaText(random)).forEach((text) =>
      [...text].forEach((_, at) =>
        assert.deepEqual(holdersInFormulaAt(text, [at]), holderByReading(text, at), `seed ${seed}: ${JSON.stringify(text)} at ${at}`),
      ),
    );
  });

  it(`finds the names handed alone as each argument read on its own (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaText(random)).forEach((text) =>
      assert.deepEqual(namesHandedAlone(text), handedByReading(text), `seed ${seed}: ${JSON.stringify(text)}`),
    );
  });

  it(`finds a computed OFFSET reference as each bracket read on its own (seed ${seed})`, () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaText(random)).forEach((text) =>
      assert.equal(computesAnOffsetBase(text), computesByReading(text), `seed ${seed}: ${JSON.stringify(text)}`),
    );
  });
});
