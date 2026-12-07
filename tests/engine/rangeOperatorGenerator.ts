// Generated range chains `<operand>:<operand>[:<operand>]` whose operands are written references, bracketed references,
// calls answering a reference, literals, calculations, calls answering a value, or errors, placed in functions that read
// a range in different ways. Each operand says what it is, so a test can say what Excel's range operator answers: the
// first operand that is no reference decides (its error, else #VALUE!); with none, the area the references bound.

import { pick, type Random } from "./seededRandom.ts";

type OperandIs = "reference" | "value" | "error";

interface Operand {
  text: string;
  is: OperandIs;
  /** The cell a reference names, written plainly. */
  cell?: string;
  /** The error code an error operand answers. */
  code?: string;
  /** A bare whole number, which beside another would make a row range. */
  rowLike?: boolean;
  /** Signed: as a first operand the sign would take the whole range. */
  signed?: boolean;
}

export interface GeneratedChain {
  /** The formula body (no `=`). */
  formula: string;
  /** The same place holding what the range operator answers: the written range of the cells, or the error. */
  predicted: string;
}

const CELLS = ["A1", "B1", "C1", "A2", "B2", "C2", "A3", "B3", "C3"];
const MOST_OPERANDS = 3;
const SPACES = ["", "", "", " "];

const cell = (random: Random): string => pick(random, CELLS);

const referenceOperands: readonly ((target: string, random: Random) => string)[] = [
  (target) => target,
  (target) => target,
  (target) => `(${target})`,
  (target) => `((${target}))`,
  (target) => `IF(TRUE,${target})`,
  (target, random) => `CHOOSE(2,${cell(random)},${target})`,
  (target) => `OFFSET(${target},0,0)`,
  (target) => `(IF(TRUE,${target}))`,
  (target) => `INDEX(${target}:${target},1,1)`,
];

/** References to an area: written, bracketed, or answered by a call choosing, indexing or offsetting one. */
const AREAS: readonly Operand[] = [
  { text: "A2:B3", is: "reference", cell: "A2:B3" },
  { text: "(A2:B3)", is: "reference", cell: "A2:B3" },
  { text: "IF(TRUE,A1:B2)", is: "reference", cell: "A1:B2" },
  { text: "CHOOSE(1,B2:C3)", is: "reference", cell: "B2:C3" },
  { text: "INDEX(A1:C3,0,2)", is: "reference", cell: "B1:B3" },
  { text: "INDEX(A1:C3,2,0)", is: "reference", cell: "A2:C2" },
  { text: "OFFSET(A1,1,1,2,2)", is: "reference", cell: "B2:C3" },
  { text: "(INDEX(A1:C3,0,2))", is: "reference", cell: "B1:B3" },
];

const VALUES: readonly Operand[] = [
  { text: "5", is: "value", rowLike: true },
  { text: "2.5", is: "value" },
  { text: '"x"', is: "value" },
  { text: "TRUE", is: "value" },
  { text: "(5)", is: "value" },
  { text: "{1,2}", is: "value" },
  { text: "(A1+0)", is: "value" },
  { text: "(B2*2)", is: "value" },
  { text: '(A1&"x")', is: "value" },
  { text: "-1", is: "value", signed: true },
  { text: "-B2", is: "value", signed: true },
  { text: "IF(TRUE,5)", is: "value" },
  { text: "ABS(-2)", is: "value" },
  { text: "SUM(A1)", is: "value" },
  { text: "(SUM(A1))", is: "value" },
];

const ERRORS: readonly Operand[] = [
  { text: "#N/A", is: "error", code: "#N/A" },
  { text: "NA()", is: "error", code: "#N/A" },
  { text: "(1/0)", is: "error", code: "#DIV/0!" },
  { text: "IF(TRUE,1/0)", is: "error", code: "#DIV/0!" },
  { text: "(A1:5)", is: "error", code: "#VALUE!" },
];

/** A function or expression the range stands in. */
const PLACES: readonly ((range: string) => string)[] = [
  (range) => range,
  (range) => `MAX(${range})`,
  (range) => `COUNT(${range})`,
  (range) => `SUM(${range})`,
  (range) => `ROWS(${range})`,
  (range) => `COLUMNS(${range})`,
  (range) => `COUNTA(${range})`,
  (range) => `SUM(${range})+1`,
  (range) => `INDEX(${range},1,1)`,
  (range) => `ISREF(${range})`,
  (range) => `IFERROR(SUM(${range}),"e")`,
  (range) => `ISERROR(${range})`,
  (range) => `NPV(0.1,${range})`,
  (range) => `IRR(${range})`,
  (range) => `MIRR(${range},0.1,0.1)`,
  (range) => `SUMPRODUCT(${range})`,
  (range) => `SUM((${range}))`,
  (range) => `SUM((${range})/100)`,
];

/** One operand: a reference half the time (a cell or an area), else a value or an error. */
function operand(random: Random): Operand {
  if (random() < 1 / 2) {
    if (random() < 1 / 3) return pick(random, AREAS);
    const target = cell(random);
    return { text: pick(random, referenceOperands)(target, random), is: "reference", cell: target };
  }
  return random() < 2 / 3 ? pick(random, VALUES) : pick(random, ERRORS);
}

/** An operand that may stand after `previous`: no two bare whole numbers side by side. */
function operandAfter(previous: Operand, random: Random): Operand {
  const next = operand(random);
  return previous.rowLike === true && next.rowLike === true ? operandAfter(previous, random) : next;
}

/** A first operand: no sign, which would take the whole range. */
function firstOperand(random: Random): Operand {
  const first = operand(random);
  return first.signed === true ? firstOperand(random) : first;
}

/** What the range operator answers for `operands`: the deciding operand's error or #VALUE!, else the written cells. */
function rangeAnswer(operands: readonly Operand[]): string {
  const deciding = operands.find((each) => each.is !== "reference");
  if (deciding === undefined) return operands.map((each) => each.cell ?? "").join(":");
  return deciding.is === "error" ? (deciding.code ?? "#VALUE!") : "#VALUE!";
}

/** A generated formula holding one range chain, and the same place holding what that chain answers. */
export function generatedChain(random: Random): GeneratedChain {
  const operands = [firstOperand(random)];
  const count = 2 + Math.floor(random() * (MOST_OPERANDS - 1));
  while (operands.length < count) operands.push(operandAfter(operands[operands.length - 1] ?? operands[0], random));
  const colon = (): string => `${pick(random, SPACES)}:${pick(random, SPACES)}`;
  const written = operands.map((each, index) => (index === 0 ? each.text : `${colon()}${each.text}`)).join("");
  const place = pick(random, PLACES);
  return { formula: place(written), predicted: place(rangeAnswer(operands)) };
}
