// Generated range chains `<operand>:<operand>[:<operand>]` whose operands are written references, bracketed references,
// calls answering a reference, literals, calculations, calls answering a value, or errors, placed in functions that read
// a range in different ways. A reference may name its sheet (the formula's own, Sheet1, or Sheet2), written, bracketed
// or inside a call, or span the sheets (`Sheet1:Sheet2!B2`). Each operand says what it is, so a test can say what
// Excel's range operator answers: the first operand that is no reference decides (its error, else #VALUE!), unless
// references before it are on two sheets or join a span of sheets to more than its area's end (#VALUE!); with none,
// the area the references bound, on their one sheet.

import { pick, type Random } from "./seededRandom.ts";

type OperandIs = "reference" | "value" | "error";
type Form = "bare" | "qualified" | "area" | "token" | "span" | "other";

interface Operand {
  text: string;
  is: OperandIs;
  /** The cell a reference names, written plainly. */
  cell?: string;
  /** The sheet a reference names, as written; none for the formula's own unnamed. */
  sheet?: string;
  /** How it is written: a bare cell, a cell after its sheet, a written area, a lone value or error token, a span of
   *  sheets, or else. */
  form?: Form;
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

const OWN_SHEET = "Sheet1";
const SHEETS = [OWN_SHEET, "Sheet2"];

interface Shape {
  write: (target: string, random: Random) => string;
  form: Form;
}

const referenceOperands: readonly Shape[] = [
  { write: (target) => target, form: "bare" },
  { write: (target) => target, form: "bare" },
  { write: (target) => `(${target})`, form: "other" },
  { write: (target) => `((${target}))`, form: "other" },
  { write: (target) => `IF(TRUE,${target})`, form: "other" },
  { write: (target, random) => `CHOOSE(2,${cell(random)},${target})`, form: "other" },
  { write: (target) => `OFFSET(${target},0,0)`, form: "other" },
  { write: (target) => `(IF(TRUE,${target}))`, form: "other" },
  { write: (target) => `INDEX(${target}:${target},1,1)`, form: "other" },
];

/** The same shapes over a reference naming its sheet; a bare cell becomes one written after its sheet. */
const sheetedOperands: readonly Shape[] = referenceOperands.map(({ write, form }) => ({ write, form: form === "bare" ? "qualified" : form }));

/** Areas naming their sheet: written (`Sheet2!A2:B3`, the second end on the first's sheet), bracketed, or called. */
const sheetedAreas = (sheet: string): readonly Operand[] => [
  { text: `${sheet}!A2:B3`, is: "reference", cell: "A2:B3", sheet, form: "area" },
  { text: `(${sheet}!A2:B3)`, is: "reference", cell: "A2:B3", sheet, form: "other" },
  { text: `IF(TRUE,${sheet}!A1:B2)`, is: "reference", cell: "A1:B2", sheet, form: "other" },
  { text: `OFFSET(${sheet}!A1,1,1,2,2)`, is: "reference", cell: "B2:C3", sheet, form: "other" },
  { text: `INDEX(${sheet}!A1:C3,0,2)`, is: "reference", cell: "B1:B3", sheet, form: "other" },
];

/** References to an area: written, bracketed, or answered by a call choosing, indexing or offsetting one. */
const AREAS: readonly Operand[] = [
  { text: "A2:B3", is: "reference", cell: "A2:B3", form: "area" },
  { text: "(A2:B3)", is: "reference", cell: "A2:B3" },
  { text: "IF(TRUE,A1:B2)", is: "reference", cell: "A1:B2" },
  { text: "CHOOSE(1,B2:C3)", is: "reference", cell: "B2:C3" },
  { text: "INDEX(A1:C3,0,2)", is: "reference", cell: "B1:B3" },
  { text: "INDEX(A1:C3,2,0)", is: "reference", cell: "A2:C2" },
  { text: "OFFSET(A1,1,1,2,2)", is: "reference", cell: "B2:C3" },
  { text: "(INDEX(A1:C3,0,2))", is: "reference", cell: "B1:B3" },
];

/** Spans of the sheets: of one cell, which a bare cell after it makes an area, and of an area. */
const SPANS: readonly Operand[] = [
  { text: "Sheet1:Sheet2!B2", is: "reference", form: "span" },
  { text: "Sheet1:Sheet2!A1:B2", is: "reference", form: "span", cell: "A1:B2" },
];

const VALUES: readonly Operand[] = [
  { text: "5", is: "value", rowLike: true, form: "token" },
  { text: "2.5", is: "value", form: "token" },
  { text: '"x"', is: "value" },
  { text: "TRUE", is: "value", form: "token" },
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
  { text: "#N/A", is: "error", code: "#N/A", form: "token" },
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

/** A reference to one cell, perhaps naming its sheet: written, bracketed, or answered by a call. */
function cellReference(random: Random): Operand {
  const target = cell(random);
  if (random() < 1 / 2) {
    const { write, form } = pick(random, referenceOperands);
    return { text: write(target, random), is: "reference", cell: target, form };
  }
  const sheet = pick(random, SHEETS);
  const { write, form } = pick(random, sheetedOperands);
  return { text: write(`${sheet}!${target}`, random), is: "reference", cell: target, sheet, form };
}

const SPAN_SHARE = 1 / 8;

/** One operand: a reference half the time (a cell, an area perhaps naming its sheet, or a span of sheets), else a value
 *  or an error. */
function operand(random: Random): Operand {
  if (random() < 1 / 2) {
    if (random() < SPAN_SHARE) return pick(random, SPANS);
    if (random() >= 1 / 3) return cellReference(random);
    return random() < 1 / 2 ? pick(random, AREAS) : pick(random, sheetedAreas(pick(random, SHEETS)));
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

/** The sheet of each end of each reference, as Excel reads them: a bare written cell after a written `Sheet!cell`
 *  ends that area, on its sheet; any other end naming no sheet is on the formula's own. */
function endSheets(operands: readonly Operand[]): string[][] {
  let startsArea = false;
  return operands.map((each, index) => {
    const previous = operands[index - 1];
    const closesArea = startsArea && (each.form === "bare" || each.form === "area");
    const ownOrCarried = closesArea ? (previous?.sheet ?? OWN_SHEET) : OWN_SHEET;
    startsArea = !closesArea && each.form === "qualified";
    if (each.form === "area" && each.sheet === undefined) return [ownOrCarried, OWN_SHEET];
    return each.sheet === undefined ? [ownOrCarried] : [each.sheet];
  });
}

/** The written range of the references: plain cells when none names a sheet, else every end on the one sheet. */
function writtenArea(operands: readonly Operand[], sheet: string | null): string {
  const cells = operands.map((each) => each.cell ?? "").join(":");
  return sheet === null ? cells : cells.replaceAll(/[A-Z]+\d+/g, (end) => `${sheet}!${end}`);
}

/** Whether `operands` are a span of one cell and a bare cell ending its area (`Sheet1:Sheet2!B2:C3`): one reference. */
const isSpanArea = ([span, end, ...rest]: readonly Operand[]): boolean =>
  rest.length === 0 && span?.form === "span" && span.cell === undefined && end?.form === "bare";

/** Whether `references` hold a span of sheets joined to more than the end of its area: a span stands alone. */
const joinsSpan = (references: readonly Operand[]): boolean =>
  references.length > 1 && references.some((each) => each.form === "span") && !isSpanArea(references);

/** What the range operator answers for `operands`: #VALUE! when references before the deciding operand are on two
 *  sheets or join a span of sheets to more, else the deciding operand's error or #VALUE!, else the written cells;
 *  undefined for a span's own area, which stays as written. */
function rangeAnswer(operands: readonly Operand[]): string | undefined {
  const decidingAt = operands.findIndex((each) => each.is !== "reference");
  const references = decidingAt === -1 ? operands : operands.slice(0, decidingAt);
  if (joinsSpan(references)) return "#VALUE!";
  const deciding = operands[decidingAt];
  if (deciding === undefined && references.some((each) => each.form === "span")) return undefined;
  const sheets = new Set(endSheets(operands).slice(0, references.length).flat());
  if (sheets.size > 1) return "#VALUE!";
  if (deciding !== undefined) return deciding.is === "error" ? (deciding.code ?? "#VALUE!") : "#VALUE!";
  return writtenArea(operands, operands.some((each) => each.sheet !== undefined) ? ([...sheets][0] ?? OWN_SHEET) : null);
}

/** The operands of one chain, two to MOST_OPERANDS. */
function chainOperands(random: Random): Operand[] {
  const operands = [firstOperand(random)];
  const count = 2 + Math.floor(random() * (MOST_OPERANDS - 1));
  while (operands.length < count) operands.push(operandAfter(operands[operands.length - 1] ?? operands[0], random));
  return operands;
}

/** Whether `operand` is TRUE written before an end on a sheet (`TRUE:Sheet1!B2`), which reads as the first sheet of a span. */
const startsLogicalSpan = (operand: Operand, next: Operand | undefined): boolean =>
  operand.form === "token" && operand.text === "TRUE" && next?.sheet !== undefined && (next.form === "qualified" || next.form === "area");

/** The chain written with `spacing` before and after each `:`, its first operand quoted when `quoteFirst`. */
function writtenChain(operands: readonly Operand[], spacing: readonly string[], quoteFirst: boolean): string {
  return operands.map((each, index) => (index === 0 ? (quoteFirst ? `'${each.text}'` : each.text) : `${spacing[index] ?? ""}${each.text}`)).join("");
}

/** A generated formula holding one range chain, and the same place holding what that chain answers. A chain that TRUE
 *  starts as a span of sheets answers what it answers quoted (`'TRUE':Sheet1!B2`), as a span from any name does; later in
 *  a chain, TRUE before a sheet joins a span to more, which the model already answers #VALUE!. */
export function generatedChain(random: Random): GeneratedChain {
  const operands = chainOperands(random);
  const spacing = operands.map((_, index) => (index === 0 ? "" : `${pick(random, SPACES)}:${pick(random, SPACES)}`));
  const written = writtenChain(operands, spacing, false);
  const place = pick(random, PLACES);
  const [first, second] = operands;
  const startsSpan = first !== undefined && startsLogicalSpan(first, second);
  const predicted = startsSpan ? writtenChain(operands, spacing, true) : (rangeAnswer(operands) ?? written);
  return { formula: place(written), predicted: place(predicted) };
}
