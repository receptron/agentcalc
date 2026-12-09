// Generated IF / NOT / AND / OR / XOR formulas checked against a reference written from the rules:
// an argument written directly is read as a logical value (text that is none is #VALUE!), while
// AND / OR / XOR read only the numbers, logical values and errors of a reference, a single cell's
// as a range's, and are #VALUE! with nothing to read; an IF among them is read as the branch it
// chooses, written in its place. The first error, in order, is the answer.
// Text reads as Excel reads it: TRUE / FALSE in any case is that logical value, empty is FALSE, any other
// text #VALUE!; given directly to AND / OR / XOR, empty or blank text is skipped and spaces around TRUE /
// FALSE allowed. A failure prints the seed; rerun one with LOGICAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const GENERATED_CASES = 1500;
const MAX_DEPTH = 3;
const LEAF_CHANCE = 0.4;
const MAX_LIST_ARGS = 3;

type Answer = number | string | boolean | { error: string };
interface Node {
  text: string;
  /** A reference AND / OR / XOR read cell by cell; its value is the first cell's. */
  cells?: Answer[];
  answer?: Answer;
  call?: { name: "IF" | "NOT" | "AND" | "OR" | "XOR"; args: Node[] };
}

const DIV_ZERO = { error: "#DIV/0!" };
const SHEET: [string, string | number | boolean, Answer][] = [
  ["A1", "hello", "hello"],
  ["B1", "TRUE", "TRUE"],
  ["C1", "", ""],
  ["D1", 1, 1],
  ["E1", 0, 0],
  ["F1", true, true],
  ["G1", "=1/0", DIV_ZERO],
  // Typed in, "5" is stored as the number.
  ["H1", "5", 5],
];
const cellNamed = (name: string): Answer => SHEET.find(([ref]) => ref === name)?.[2] ?? "";
const references: Node[] = SHEET.map(([ref, , answer]) => ({ text: ref, cells: [answer], answer }));
const ranges: Node[] = [
  { text: "A1:H1", cells: SHEET.map(([, , answer]) => answer) },
  { text: "D1:F1", cells: ["D1", "E1", "F1"].map(cellNamed) },
];
const direct: Node[] = [
  ...[
    ['"hello"', "hello"],
    ['"TRUE"', "TRUE"],
    ['""', ""],
    ['"0"', "0"],
    ['"5"', "5"],
    ['" TRUE "', " TRUE "],
    ['"  "', "  "],
  ].map(([text, answer]) => ({ text: text ?? "", answer: answer ?? "" })),
  { text: "1", answer: 1 },
  { text: "0", answer: 0 },
  { text: "TRUE", answer: true },
  { text: "FALSE", answer: false },
  { text: "D1>0", answer: true },
  { text: 'A1="hello"', answer: true },
  { text: "LEN(A1)", answer: 5 },
  { text: "UPPER(A1)", answer: "HELLO" },
];

const isError = (answer: Answer): answer is { error: string } => typeof answer === "object";

const LOGICAL_WORD = /^(?:true|false)$/i;

function logical(answer: Answer): boolean | { error: string } {
  if (isError(answer) || typeof answer === "boolean") return answer;
  if (typeof answer === "number") return answer !== 0;
  if (answer === "") return false;
  return LOGICAL_WORD.test(answer) ? answer.toLowerCase() === "true" : { error: "#VALUE!" };
}

/** A value written directly into AND / OR / XOR: blank text skipped, TRUE / FALSE read with spaces around. */
function directListValue(answer: Answer): Answer[] {
  if (typeof answer !== "string") return [answer];
  const text = answer.trim();
  if (text === "") return [];
  return [LOGICAL_WORD.test(text) ? text : answer];
}

const countsInReference = (answer: Answer): boolean => typeof answer !== "string";

/** What an IF in a list is read as: the branch its condition chooses, as if written there, so a
 *  chosen reference is read as a reference. A failed condition leaves the IF, which answers the error. */
function chosenNode(node: Node): Node {
  if (node.call?.name !== "IF") return node;
  const [condition, whenTrue, whenFalse] = node.call.args;
  const holds = logical(expected(condition ?? node));
  const branch = isError(holds) ? undefined : holds ? whenTrue : whenFalse;
  return branch ? chosenNode(branch) : node;
}

function listValues(args: Node[]): Answer[] {
  return args.map(chosenNode).flatMap((arg) => (arg.cells ? arg.cells.filter(countsInReference) : directListValue(expected(arg))));
}

function combined(name: "AND" | "OR" | "XOR", args: Node[]): Answer {
  const read = listValues(args).map(logical);
  const error = read.find(isError);
  if (error) return error;
  const logicals = read.filter((value): value is boolean => typeof value === "boolean");
  if (logicals.length === 0) return { error: "#VALUE!" };
  const trues = logicals.filter(Boolean).length;
  if (name === "AND") return trues === logicals.length;
  return name === "OR" ? trues > 0 : trues % 2 === 1;
}

function expected(node: Node): Answer {
  if (!node.call) return node.answer ?? "";
  const { name, args } = node.call;
  if (name === "IF" || name === "NOT") {
    const condition = logical(expected(args[0] ?? node));
    if (isError(condition)) return condition;
    if (name === "NOT") return !condition;
    return expected((condition ? args[1] : args[2]) ?? node);
  }
  return combined(name, args);
}

// IF's branches and conditions take direct values only: a reference there would come back as its
// value, and a range would spill.
function directNode(random: Random, depth: number): Node {
  if (depth >= MAX_DEPTH || random() < LEAF_CHANCE) return pick(random, random() < 0.5 ? direct : references.filter((ref) => ref.text !== "C1"));
  return callNode(random, depth);
}

function listArg(random: Random, depth: number): Node {
  if (random() < LEAF_CHANCE / 2) return pick(random, random() < 0.5 ? ranges : references);
  return directNode(random, depth + 1);
}

function callNode(random: Random, depth: number): Node {
  const name = pick(random, ["IF", "NOT", "AND", "OR", "XOR"] as const);
  const next = (): Node => directNode(random, depth + 1);
  const args =
    name === "IF"
      ? [next(), next(), next()]
      : name === "NOT"
        ? [next()]
        : Array.from({ length: 1 + Math.floor(random() * MAX_LIST_ARGS) }, () => listArg(random, depth));
  const text = `${name}(${args.map((arg) => arg.text).join(",")})`;
  return { text, call: { name, args } };
}

const shown = (answer: Answer): string | number | boolean => (isError(answer) ? answer.error : answer);

function engineAnswers(formulas: string[]): unknown[] {
  const data = formulas.map((formula) => [...SHEET.map(([, value]) => ({ v: value })), { v: formula }]);
  const sheet = new SpreadsheetEngine().calculate({ name: "S", data }).data;
  return formulas.map((_, row) => cellAt(sheet, row, SHEET.length));
}

const baseSeed = Number(process.env["LOGICAL_SEED"] ?? Date.now() % 1_000_000);

describe("logical functions against a reference of the reading rules", () => {
  it(`agree on ${GENERATED_CASES} generated formulas (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    const nodes = Array.from({ length: GENERATED_CASES }, () => callNode(random, 0)).filter((node) => node.call?.name !== "IF");
    const answers = engineAnswers(nodes.map((node) => `=${node.text}`));
    nodes.forEach((node, index) => assert.equal(answers[index], shown(expected(node)), `seed ${baseSeed}: =${node.text}`));
  });
});
