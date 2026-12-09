// An R1C1 formula (as Google Sheets puts one on the clipboard) rewritten in A1 notation for a given cell, by Excel's
// R1C1 grammar. Unit cases both ways; a round trip over generated formulas (each printed in A1, written as R1C1 relative
// to a random cell, converted back); and INDIRECT's own R1C1 reader as a second reading of every in-grid reference.
// Rerun the generated checks with R1C1_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { r1c1FormulaToA1, type FormulaCell } from "../../src/engine/r1c1Formula.ts";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "../../src/engine/excelGrid.ts";
import { indirectBounds, referenceBounds } from "../../src/engine/referenceArithmetic.ts";
import { isCellReferenceName } from "../../src/engine/boundNames.ts";
import { printExcelFormula } from "../../src/vue/excelFormulaPrinter.ts";
import type { FormulaNode } from "../../src/vue/excelFormulaAst.ts";
import { expression } from "../vue/formulaAstGenerator.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env.R1C1_SEED ?? Date.now() % 1_000_000);
const ROUNDS = 3000;
const B5: FormulaCell = { row: 4, col: 1 };
const A1: FormulaCell = { row: 0, col: 0 };
const LAST: FormulaCell = { row: EXCEL_ROWS - 1, col: EXCEL_COLUMNS - 1 };

const at = (formula: string, home: FormulaCell = B5): string | null => r1c1FormulaToA1(formula, home);

describe("r1c1FormulaToA1: cells", () => {
  it("reads Microsoft's examples: R[-2]C, R[2]C[2], R2C2, R[-1], R", () => {
    assert.equal(at("=R[-2]C"), "=B3");
    assert.equal(at("=R[2]C[2]"), "=D7");
    assert.equal(at("=R2C2"), "=$B$2");
    assert.equal(at("=SUM(R[-1])"), "=SUM(4:4)");
    assert.equal(at("=SUM(R)"), "=SUM(5:5)");
  });

  it("writes absolute parts with $ and relative ones without, mixed in either order", () => {
    assert.equal(at("=R2C3+R[-1]C[2]+R2C[1]+R[1]C3+RC+R[0]C[0]"), "=$C$2+D4+C$2+$C6+B5+B5");
  });

  it("reads Sheets' own spelling, R[0]C[0] offsets in a range", () => {
    assert.equal(at("=SUM(R[-2]C[0]:R[-1]C[0])"), "=SUM(B3:B4)");
  });

  it("reads R and C in either case", () => {
    assert.equal(at("=r[1]c+rc[-1]+R1c1"), "=B6+A5+$A$1");
  });

  it("reaches the grid's last cell and first cell from each other", () => {
    assert.equal(at(`=R[${EXCEL_ROWS - 1}]C[${EXCEL_COLUMNS - 1}]`, A1), "=XFD1048576");
    assert.equal(at(`=R[${1 - EXCEL_ROWS}]C[${1 - EXCEL_COLUMNS}]`, LAST), "=A1");
    assert.equal(at(`=R${EXCEL_ROWS}C${EXCEL_COLUMNS}`), "=$XFD$1048576");
  });
});

describe("r1c1FormulaToA1: whole rows and columns", () => {
  it("spans a lone row or column over itself", () => {
    assert.equal(at("=SUM(R2)+SUM(C3)+SUM(C[-1])+SUM(C)"), "=SUM($2:$2)+SUM($C:$C)+SUM(A:A)+SUM(B:B)");
  });

  it("joins two rows or two columns into one range", () => {
    assert.equal(at("=SUM(R[1]:R[2])+SUM(R1:R[1])+SUM(C[-1]:C)+SUM(C1:C3)"), "=SUM(6:7)+SUM($1:6)+SUM(A:B)+SUM($A:$C)");
  });

  it("leaves a row beside a cell as two references, as `:` joins them", () => {
    assert.equal(at("=SUM(R1C1:R2)"), "=SUM($A$1:$2:$2)");
    assert.equal(at("=SUM(R1:C2)"), "=SUM($1:$1:$B:$B)");
  });
});

describe("r1c1FormulaToA1: sheets", () => {
  it("keeps a sheet prefix as written: bare, quoted, a 3-D span", () => {
    assert.equal(at("=Data!R1C1+'My data'!R[1]C+Jan:Mar!RC+'It''s'!C2"), "=Data!$A$1+'My data'!B6+Jan:Mar!B5+'It''s'!$B:$B");
  });

  it("reads a quoted sheet named like a reference, or holding !, as a name only", () => {
    assert.equal(at("='R1C1'!R1C1+'a!R1C1'!RC"), "='R1C1'!$A$1+'a!R1C1'!B5");
  });

  it("joins a range whose second end names its sheet again", () => {
    assert.equal(at("=SUM(Data!R1:Data!R3)+SUM(Data!R1C1:'My data'!R2C2)"), "=SUM(Data!$1:Data!$3)+SUM(Data!$A$1:'My data'!$B$2)");
  });

  it("joins a range whose second end is followed by a range on another sheet, not read as a 3-D prefix", () => {
    assert.equal(at("=SUM(R[1]:R3:'Q1'!R1C1)+SUM(C1:C2:Data!x)"), "=SUM(6:$3:'Q1'!$A$1)+SUM($A:$B:Data!x)");
  });

  it("does not read a word followed by ! as a reference: it is a sheet's name", () => {
    assert.equal(at("=R1C1!A1"), "=R1C1!A1");
  });
});

describe("r1c1FormulaToA1: off the grid", () => {
  it("is #REF! for a relative reference landing past an edge, its sheet prefix kept", () => {
    assert.equal(at("=R[-5]C+1"), "=#REF!+1");
    assert.equal(at("=RC[-2]"), "=#REF!");
    assert.equal(at("=R[1]C", LAST), "=#REF!");
    assert.equal(at("=RC[1]", LAST), "=#REF!");
    assert.equal(at("=Data!R[-5]C"), "=Data!#REF!");
  });

  it("is #REF! for a whole range when either end lands off it", () => {
    assert.equal(at("=SUM(R[-5]C:R1C1)"), "=SUM(#REF!)");
    assert.equal(at("=SUM(R1C1:R[-5]C)"), "=SUM(#REF!)");
    assert.equal(at("=SUM(R[-5]:R[1])"), "=SUM(#REF!)");
    assert.equal(at("=SUM(Data!R1C1:Data!R[-9]C)"), "=SUM(Data!#REF!)");
  });

  it("is #REF! for an offset as long as the axis or longer, which Excel's INDIRECT also refuses", () => {
    assert.equal(at(`=R[${EXCEL_ROWS}]C`, A1), "=#REF!");
    assert.equal(at("=R[-99999999999999999999]C"), "=#REF!");
  });

  it("is null for an absolute part no reference writes: row or column 0, past the last", () => {
    ["=R0C1", "=R1C0", `=R${EXCEL_ROWS + 1}C1`, `=C${EXCEL_COLUMNS + 1}`, "=R0", "=SUM(R1C1:R0C1)", "=1+R99999999999999999999"].forEach((formula) =>
      assert.equal(at(formula), null, formula),
    );
  });
});

describe("r1c1FormulaToA1: what is left alone", () => {
  it("leaves quoted text alone, doubled quotes and an unclosed quote included", () => {
    assert.equal(at('="R1C1"&"R[1]C ""RC"" C3"&RC'), '="R1C1"&"R[1]C ""RC"" C3"&B5');
    assert.equal(at('=RC&"R1C1'), '=B5&"R1C1');
  });

  it("leaves a word that does not read whole as a reference: names, functions, errors", () => {
    const words = "=ROUND(R1C1X,RCX)+CR1+RC1A+R1C1.x+Rx+COUNT(Cx)+R_1+RC_+#REF!+#NULL!+CHOOSE(1,2)+r1c1z+R1C1𠮷+RC税+𠮷R1C1";
    assert.equal(at(words), words);
  });

  it("copies a bracketed run that is no R1C1 part: a structured reference, an external workbook", () => {
    assert.equal(at("=SUM(Table1[R1C1])+Table1[[#This Row],[RC]]+[1]Sheet1!R1C1"), "=SUM(Table1[R1C1])+Table1[[#This Row],[RC]]+[1]Sheet1!$A$1");
    assert.equal(at("=Table1[R1C1"), "=Table1[R1C1");
  });

  it("reads a spilled reference and numbers around references", () => {
    assert.equal(at("=R1C1#+1E5*R[1]C+.5-2.5E+3"), "=$A$1#+1E5*B6+.5-2.5E+3");
  });

  it("leaves a formula without references, and an empty one, as it is", () => {
    assert.equal(at("=1+2"), "=1+2");
    assert.equal(at(""), "");
    assert.equal(at('=LET(x,1,x+"a")'), '=LET(x,1,x+"a")');
  });

  it("refuses as names every bracket-free word it reads as a reference, as Excel refuses R1C or RC as a name", () => {
    ["R", "C", "RC", "R1", "C1", "R1C", "RC1", "R1C1", "r2c3", "R1048576C16384"].forEach((word) => {
      assert.notEqual(at(`=${word}`), `=${word}`, word);
      assert.ok(isCellReferenceName(word) || /^[RC]$/i.test(word), word);
    });
  });
});

// ---- Generated: A1 formula -> R1C1 relative to a cell -> A1 ----

type ReferenceNode = Extract<FormulaNode, { kind: "cell" | "column" | "row" }>;

const TRICKY_NAMES = ["R1C1X", "RCX", "CR1", "R1C1.x", "Rx", "Cx", "rate_x"];
const TRICKY_FUNCTIONS = ["ROUND", "CHOOSE", "COUNTIF", "RANK.EQ", "SUM", "CONCAT"];
const TRICKY_TEXTS = ["R1C1", "R[1]C[-1]", 'say "RC"', "C3:C4"];

/** An axis part in R1C1: absolute `R5`, or relative to `home`, an offset of 0 written bare or as `[0]`, in either case. */
function axisText(random: Random, letter: string, index: number, home: number, absolute: boolean): string {
  const written = random() < 0.2 ? letter.toLowerCase() : letter;
  if (absolute) return `${written}${index}`;
  const offset = index - home;
  return offset === 0 && random() < 0.5 ? written : `${written}[${offset}]`;
}

const columnNumber = (letters: string): number => [...letters].reduce((total, char) => total * 26 + char.charCodeAt(0) - 64, 0);

/** A reference node as the R1C1 name it is written as from `home`. */
function r1c1Name(random: Random, node: ReferenceNode, home: FormulaCell): string {
  const row = (index: number, absolute: boolean): string => axisText(random, "R", index, home.row + 1, absolute);
  const col = (letters: string, absolute: boolean): string => axisText(random, "C", columnNumber(letters), home.col + 1, absolute);
  if (node.kind === "cell") return `${row(node.row, node.rowAbsolute)}${col(node.column, node.columnAbsolute)}`;
  return node.kind === "row" ? row(node.row, node.absolute) : col(node.column, node.absolute);
}

/** The tree with its names, calls and texts swapped for R1C1 look-alikes some of the time, and a spilled cell as the
 *  call the printer stores it as, so that it prints alike with the cell written either way. */
function withLookAlikes(random: Random, node: FormulaNode): FormulaNode {
  const swap = random() < 0.5;
  if (node.kind === "spill" && node.operand.kind === "cell" && node.operand.sheet?.last === undefined) {
    return { kind: "call", name: "_xlfn.ANCHORARRAY", args: [node.operand] };
  }
  if (node.kind === "name" && swap) return { ...node, name: pick(random, TRICKY_NAMES) };
  if (node.kind === "text" && swap) return { ...node, value: pick(random, TRICKY_TEXTS) };
  if (node.kind === "call")
    return { ...node, name: swap ? pick(random, TRICKY_FUNCTIONS) : node.name, args: node.args.map((arg) => withLookAlikes(random, arg)) };
  return mapChildren(node, (child) => withLookAlikes(random, child));
}

/** The tree with every cell, row and column written as R1C1 from `home`. */
function asR1C1(random: Random, node: FormulaNode, home: FormulaCell): FormulaNode {
  if (node.kind === "cell" || node.kind === "row" || node.kind === "column") {
    return { kind: "name", name: r1c1Name(random, node, home), ...(node.sheet && { sheet: node.sheet }) };
  }
  return mapChildren(node, (child) => asR1C1(random, child, home));
}

function mapChildren(node: FormulaNode, map: (child: FormulaNode) => FormulaNode): FormulaNode {
  switch (node.kind) {
    case "binary":
      return { ...node, left: map(node.left), right: map(node.right) };
    case "prefix":
    case "percent":
    case "spill":
      return { ...node, operand: map(node.operand) };
    case "call":
      return { ...node, args: node.args.map(map) };
    case "invoke":
      return { ...node, callee: map(node.callee), args: node.args.map(map) };
    case "array":
      return { ...node, rows: node.rows.map((row) => row.map(map)) };
    default:
      return node;
  }
}

const randomCell = (random: Random): FormulaCell => ({
  row: Math.floor(random() * EXCEL_ROWS),
  col: Math.floor(random() * EXCEL_COLUMNS),
});

describe(`r1c1FormulaToA1: generated round trips (R1C1_SEED=${SEED})`, () => {
  it("converts every generated formula, written as R1C1 from a random cell, back to its A1 text", () => {
    const random = seededRandom(SEED);
    const failures = Array.from({ length: ROUNDS }, () => {
      const tree = withLookAlikes(random, expression(random));
      const home = randomCell(random);
      const r1c1 = `=${printExcelFormula(asR1C1(random, tree, home))}`;
      const expected = `=${printExcelFormula(tree)}`;
      return r1c1FormulaToA1(r1c1, home) === expected ? null : { r1c1, home, expected, got: r1c1FormulaToA1(r1c1, home) };
    }).filter((failure) => failure !== null);
    assert.deepEqual(failures.slice(0, 3), [], `${failures.length} of ${ROUNDS} differ`);
  });
});

// ---- Generated: against INDIRECT's own R1C1 reader ----

/** A random R1C1 part: absolute, or relative, perhaps reaching off the grid. */
function randomPart(random: Random, letter: string, home: number, axisLength: number): string {
  if (random() < 0.3) return `${letter}${1 + Math.floor(random() * axisLength)}`;
  const reach = random() < 0.5 ? 3 : axisLength;
  const offset = Math.floor((random() * 2 - 1) * reach);
  return random() < 0.2 && offset === 0 ? letter : `${letter}[${offset}]`;
}

const randomEnd = (random: Random, home: FormulaCell): string =>
  `${randomPart(random, "R", home.row, EXCEL_ROWS)}${randomPart(random, "C", home.col, EXCEL_COLUMNS)}`;

/** Where an R1C1 reference lands without wrapping, as a moved formula's does: null when off the grid. */
function landsOnGrid(reference: string, home: FormulaCell): boolean {
  return [...reference.matchAll(/([RC])\[(-?\d+)\]/g)].every(([, letter, offset]) => {
    const index = (letter === "R" ? home.row : home.col) + Number(offset);
    return index >= 0 && index < (letter === "R" ? EXCEL_ROWS : EXCEL_COLUMNS);
  });
}

describe(`r1c1FormulaToA1 against INDIRECT's R1C1 reading (R1C1_SEED=${SEED})`, () => {
  it("names the cells INDIRECT(text, FALSE) names, and #REF! exactly where a part lands off the grid", () => {
    const random = seededRandom(SEED + 1);
    const failures = Array.from({ length: ROUNDS }, () => {
      const home = randomCell(random);
      const reference = random() < 0.5 ? randomEnd(random, home) : `${randomEnd(random, home)}:${randomEnd(random, home)}`;
      const a1 = r1c1FormulaToA1(`=${reference}`, home)?.slice(1) ?? "";
      const agrees = landsOnGrid(reference, home)
        ? isDeepStrictEqual(referenceBounds(a1.replaceAll("$", "")), indirectBounds(reference, false, home))
        : a1 === "#REF!";
      return agrees ? null : { reference, home, a1 };
    }).filter((failure) => failure !== null);
    assert.deepEqual(failures.slice(0, 3), [], `${failures.length} of ${ROUNDS} differ`);
  });
});
