/**
 * A workbook's own functions, run in QuickJS (#114).
 *
 * QuickJS is a JavaScript engine compiled to WebAssembly: a function runs inside it with no DOM,
 * no network, no file system and no timers, under a memory cap and a deadline, and a call is
 * synchronous — so the engine's synchronous handlers can call it directly. Only loading the
 * WebAssembly is asynchronous, which is why a caller loads a workbook's functions before
 * calculating it, and a workbook without functions never loads QuickJS at all.
 */

import {
  DefaultIntrinsics,
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type InterruptHandler,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSSyncVariant,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import { functionRegistry, answersTable, type FunctionContext, type FunctionDefinition } from "./registry";
// The built-ins registered before any check: a workbook may not redefine one, and asking before
// they are loaded would answer that none exist.
import "./functions";
import { checkedSpecs, functionSource, specsOf, type CustomFunctionProblem, type CustomFunctionSpec } from "./customFunctionSpecs";
import { rangeOrCellArea } from "./formulaRefs";
import { areaCells, areaSize } from "./cellArea";
import { indexToColumn } from "./parser";
import { NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";
import { fitsInSheet, normalizedValue } from "./cellArray";
import { afterSteps } from "./stepBudget";
import { recordingInterrupts } from "./interruptRecord";
import { isBlankElement } from "./blankElement";

/** Loading a function may run this many QuickJS interrupt checks (a fixed count of instructions
 *  each). A body that only defines its function needs none; one that closes its function early and
 *  runs code is stopped here, at the same point on every machine. */
const LOAD_STEP_LIMIT = 300;
/** One call may run this long before it is stopped (#NUM!). */
const CALL_LIMIT_MS = 50;
/** All the calls of one calculation together may run this long. */
const CALCULATION_LIMIT_MS = 2000;
/** The memory a workbook's functions may use between them. */
const MEMORY_LIMIT_BYTES = 16 * 1024 * 1024;
const STACK_LIMIT_BYTES = 1024 * 1024;
// Without regular expressions: compiling a pattern is native work no interrupt or deadline can stop,
// and a body could build and compile long ones in a loop. A literal is then a SyntaxError while the
// body loads; a pattern built at run time fails its call. Formulas keep REGEXTEST and the rest.
const INTRINSICS = { ...DefaultIntrinsics, RegExp: false };
// What QuickJS says when a body holds a regular-expression literal.
const NO_REGEXP = "RegExp are not supported";
/** The most cells one argument may hand a function. */
const MAX_ARGUMENT_CELLS = 100_000;

// `fn(...JSON.parse(args))`: every argument crosses as one JSON string, so no value is built
// handle by handle on this side. What it returns crosses back the same way, as one JSON string the
// caller writes inside the VM, under the call's deadline: each cell tagged by its type alone (an
// object is #VALUE! without a property of it being read), and an array as a table — its rows, an
// element that is not an array being a row of one cell. decodedResult checks every part of it.
const CALLER_SOURCE = `(fn, args) => {
  const cell = (v) =>
    typeof v === "number" ? (Number.isFinite(v) ? ["n", v] : ["e", "#NUM!"])
    : typeof v === "string" ? ["s", v]
    : typeof v === "boolean" ? ["b", v]
    : v === null || v === undefined ? ["z"]
    : ["e", "#VALUE!"];
  let encoded;
  try {
    const result = fn(...JSON.parse(args));
    if (!Array.isArray(result)) encoded = JSON.stringify(["v", cell(result)]);
    else encoded = JSON.stringify(["t", result.map((row) => (Array.isArray(row) ? row.map(cell) : [cell(row)]))]);
  } catch (thrown) {
    return [thrown];
  }
  // Only a caught throw answers an object: a replaced JSON.stringify can answer anything.
  return typeof encoded === "string" ? encoded : undefined;
}`;

/** `source` evaluated as [true, its value], or [false, what it threw]: only the interrupt's stop, which no catch can
 *  hold, escapes. A statement rather than a function, so loading runs in no frame more than it did. */
const caughtSource = (source: string): string => `try { [true, ${source}]; } catch (thrown) { [false, thrown]; }`;

// An optional sheet before a reference: `Data!`, `'My data'!`.
const SHEET = "(?:(?:'(?:[^']|'')+'|[^!'\"(),]+)!)?";
// A range: `$B$2:$C$9`, `Data!B2:B9`. A single cell (`B2`) is a value, not a range.
const RANGE = new RegExp(`^${SHEET}\\$?[A-Z]+\\$?\\d+:\\$?[A-Z]+\\$?\\d+$`, "i");
const SINGLE_CELL = new RegExp(`^${SHEET}\\$?[A-Z]+\\$?\\d+$`, "i");

let quickJSVariant: Promise<QuickJSSyncVariant> | null = null;

/** A QuickJS module of its own for each set of functions. QuickJS can abort while freeing a runtime
 *  (`list_empty(&rt->gc_obj_list)`, seen after a calculation ran out of time), and an aborted module
 *  is unusable: shared, it would take every later workbook's functions with it. Instantiating one is
 *  a few milliseconds; only the code is loaded once, and only when a workbook has functions. */
const newQuickJSModule = async (): Promise<QuickJSWASMModule> => {
  // A failed import is not kept: the next workbook with functions tries again.
  quickJSVariant ??= import("@jitl/quickjs-singlefile-mjs-release-sync").then(
    (variant) => variant.default,
    (error: unknown) => {
      quickJSVariant = null;
      throw error;
    },
  );
  return newQuickJSWASMModuleFromVariant(await quickJSVariant);
};

/** A workbook's functions, ready to be made visible to a calculation with {@link calculateWith}. */
export interface CustomFunctionSet {
  definitions: ReadonlyMap<string, FunctionDefinition>;
  /** The definitions that could not be used, and why. */
  problems: CustomFunctionProblem[];
  /** Marks the start of one calculation, for {@link CALCULATION_LIMIT_MS}. */
  startCalculation(): void;
  dispose(): void;
}

// No clock to start and nothing to release.
const nothingToDo = (): void => undefined;

/** The set for a workbook that defines no functions. */
export const NO_CUSTOM_FUNCTIONS: CustomFunctionSet = { definitions: new Map(), problems: [], startCalculation: nothingToDo, dispose: nothingToDo };

/** Calculate with `set`'s functions visible: `calculateWith(set, () => engine.calculate(sheet, sheets))`. */
export function calculateWith<T>(set: CustomFunctionSet, calculate: () => T): T {
  set.startCalculation();
  return functionRegistry.withOverlay(set.definitions, calculate);
}

/** The functions defined across `sheets` (each sheet's optional `functions`). */
export async function loadCustomFunctions(sheets: readonly { functions?: unknown }[]): Promise<CustomFunctionSet> {
  const specs = sheets.flatMap((sheet) => specsOf(sheet.functions));
  const { usable, problems } = checkedSpecs(specs, (name) => functionRegistry.isBuiltIn(name));
  if (usable.size === 0) return { ...NO_CUSTOM_FUNCTIONS, problems };
  return buildSet(await newQuickJSModule(), usable, problems);
}

function buildSet(module: QuickJSWASMModule, usable: Map<string, CustomFunctionSpec>, problems: CustomFunctionProblem[]): CustomFunctionSet {
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
  runtime.setMaxStackSize(STACK_LIMIT_BYTES);
  const clock = { calculationStart: Date.now() };
  // Each context with the handles it hands out; a handle is released before its context is.
  const contexts: { vm: QuickJSContext; handles: QuickJSHandle[] }[] = [];
  const definitions = new Map<string, FunctionDefinition>();
  usable.forEach((spec, key) => {
    // A context per function: one definition can change its own globals, never another's.
    const vm = runtime.newContext({ intrinsics: INTRINSICS });
    const handles: QuickJSHandle[] = [];
    contexts.push({ vm, handles });
    // A body that closes its function early runs code right here, so loading is bounded too: by
    // the work done, not a clock, or a slow machine would report a sound function as broken.
    const compiled = underInterrupt(runtime, afterSteps(LOAD_STEP_LIMIT), (interrupted) => {
      const result = vm.evalCode(caughtSource(functionSource(spec)));
      if (!result.error) return loaded(vm, result.value);
      if (!interrupted()) return { error: loadError(messageOf(vm, result.error)) };
      result.error.dispose();
      return { error: NEVER_FINISHES };
    });
    if ("error" in compiled) {
      problems.push({ name: spec.name, reason: `does not compile: ${compiled.error}` });
      return;
    }
    const caller = vm.unwrapResult(vm.evalCode(CALLER_SOURCE));
    handles.push(compiled.fn, caller);
    const call = { vm, runtime, caller, fn: compiled.fn };
    definitions.set(
      key,
      definitionFor(spec, (json) => callInVm(call, json, clock.calculationStart)),
    );
  });
  // Never throws: if QuickJS aborts while freeing, this set's module is simply dropped with it.
  const dispose = () => {
    try {
      contexts.forEach(({ vm, handles }) => {
        handles.forEach((handle) => handle.dispose());
        vm.dispose();
      });
      runtime.dispose();
    } catch {
      // The module is this set's alone; nothing else uses it.
    }
  };
  return { definitions, problems, startCalculation: () => (clock.calculationStart = Date.now()), dispose };
}

/** The `message` of what a VM call threw, or "" when it has none that is text; the handle released.
 *  Reading `message` can run a getter, so it is read under the caller's deadline. */
function messageOf(vm: QuickJSContext, error: QuickJSHandle): string {
  try {
    const message = vm.getProp(error, "message");
    const text = vm.typeof(message) === "string" ? vm.getString(message) : "";
    message.dispose();
    return text;
  } catch {
    return "";
  } finally {
    error.dispose();
  }
}

type Invoke = (argumentsJson: string) => FormulaValue;

/** One compiled function and the context it lives in. */
interface CompiledCall {
  vm: QuickJSContext;
  runtime: QuickJSRuntime;
  caller: QuickJSHandle;
  fn: QuickJSHandle;
}

/** Run one call: the arguments as JSON, under the call's deadline and what is left of the calculation's. */
function callInVm({ vm, runtime, caller, fn }: CompiledCall, json: string, calculationStart: number): FormulaValue {
  const deadline = Math.min(Date.now() + CALL_LIMIT_MS, calculationStart + CALCULATION_LIMIT_MS);
  if (Date.now() >= deadline) return NUM_ERROR;
  return underDeadline(runtime, deadline, (interrupted) => {
    const argsHandle = vm.newString(json);
    const result = vm.callFunction(caller, vm.undefined, fn, argsHandle);
    argsHandle.dispose();
    if (!result.error) return callAnswer(vm, result.value);
    // The caller catches whatever the function throws, so only the interrupt's stop escapes it.
    result.error.dispose();
    return interrupted() ? NUM_ERROR : VALUE_ERROR;
  });
}

/** What the caller answered: its encoded result, or #VALUE! for what the function threw, whose message is still read,
 *  under the call's deadline, as a getter on it may run. */
function callAnswer(vm: QuickJSContext, answer: QuickJSHandle): FormulaValue {
  const kind = vm.typeof(answer);
  const encoded = kind === "string" ? vm.getString(answer) : null;
  const thrown = kind === "object" ? vm.getProp(answer, 0) : null;
  answer.dispose();
  if (thrown) messageOf(vm, thrown);
  return encoded === null ? VALUE_ERROR : decodedResult(encoded);
}

/** A load that finished: the function, or why it did not compile, from what `caughtSource` caught. */
function loaded(vm: QuickJSContext, outcome: QuickJSHandle): { fn: QuickJSHandle } | { error: string } {
  const [succeeded, item] = [vm.getProp(outcome, 0), vm.getProp(outcome, 1)];
  const isFunction = vm.dump(succeeded) === true;
  succeeded.dispose();
  outcome.dispose();
  return isFunction ? { fn: item } : { error: loadError(messageOf(vm, item)) };
}

const NEVER_FINISHES = "it runs code that does not finish while loading";

/** Why a body that was not stopped did not load, as the problem reports it. */
const loadError = (message: string): string => {
  if (message === NO_REGEXP) return "it uses a regular expression, which a workbook function cannot (use REGEXTEST, REGEXEXTRACT or REGEXREPLACE in a formula)";
  return message || "it stopped while loading";
};

/** Run `work` with the VM interrupted at `deadline` — every step that can execute workbook code:
 *  the call, and reading what it returned or threw (a getter, a toJSON, a Proxy all run code). */
function underDeadline<T>(runtime: QuickJSRuntime, deadline: number, work: (interrupted: () => boolean) => T): T {
  return underInterrupt(runtime, shouldInterruptAfterDeadline(deadline), work);
}

/** Run `work` with the VM interrupted when `shouldInterrupt` says so; `work` is told whether it has been. */
function underInterrupt<T>(runtime: QuickJSRuntime, shouldInterrupt: InterruptHandler, work: (interrupted: () => boolean) => T): T {
  const { handler, fired } = recordingInterrupts(shouldInterrupt);
  runtime.setInterruptHandler(handler);
  try {
    return work(fired);
  } finally {
    runtime.removeInterruptHandler();
  }
}

/** What a function returned, as a cell holds it: a finite number, text or a logical; else an error. */
export function asCellValue(value: unknown): CellValue {
  if (typeof value === "number") return Number.isFinite(value) ? value : NUM_ERROR;
  if (typeof value === "string" || typeof value === "boolean") return value;
  return VALUE_ERROR;
}

/** One tagged cell as the caller wrote it, or null for anything else. A blank (`["z"]`) is "" in a
 *  table and #VALUE! on its own, as a function returning nothing has always been. */
function decodedCell(tagged: unknown): CellValue | null {
  if (!Array.isArray(tagged)) return null;
  if (tagged.length === 1) return tagged[0] === "z" ? "" : null;
  if (tagged.length !== 2) return null;
  const [tag, value] = tagged;
  if (tag === "n" && typeof value === "number") return asCellValue(value);
  if ((tag === "s" && typeof value === "string") || (tag === "b" && typeof value === "boolean")) return value;
  if (tag === "e" && value === "#NUM!") return NUM_ERROR;
  return tag === "e" && value === "#VALUE!" ? VALUE_ERROR : null;
}

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** What the caller wrote back: one value, or a table of rows (ragged rows are filled with #N/A, and
 *  a table larger than a sheet holds is #VALUE!). Anything not shaped as the caller writes it is #VALUE!. */
export function decodedResult(encoded: string): FormulaValue {
  const parsed = parsedJson(encoded);
  if (!Array.isArray(parsed) || parsed.length !== 2) return VALUE_ERROR;
  const [kind, payload] = parsed;
  if (kind === "v") {
    const value = decodedCell(payload);
    return value === null || value === "" ? VALUE_ERROR : value;
  }
  if (kind !== "t" || !Array.isArray(payload) || !payload.every(Array.isArray)) return VALUE_ERROR;
  const rows = payload.map((row: unknown[]) => row.map(decodedCell));
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0);
  if (!fitsInSheet(rows.length, width)) return VALUE_ERROR;
  return rows.every((row) => row.every((cell) => cell !== null)) ? normalizedValue(rows.map((row) => row.map((cell) => cell ?? VALUE_ERROR))) : VALUE_ERROR;
}

function definitionFor(spec: CustomFunctionSpec, invoke: Invoke): FunctionDefinition {
  const description = spec.description ?? `Defined in this workbook (${spec.params.join(", ")})`;
  return {
    name: spec.name.toUpperCase(),
    minArgs: spec.params.length,
    maxArgs: spec.params.length,
    description,
    category: "Workbook",
    spills: true,
    handler: (args, context) => {
      const values = args.map((arg) => argumentValue(arg.trim(), context));
      const failed = values.find(isSpreadsheetErrorValue);
      return failed ?? invoke(JSON.stringify(values));
    },
  };
}

type JsonCell = number | string | boolean | null;
type ArgumentValue = JsonCell | JsonCell[][] | SpreadsheetError;

/** A cell value as the function sees it: a blank is null, an error stops the call. */
const toJsonCell = (value: CellValue): JsonCell | SpreadsheetError => {
  if (isSpreadsheetErrorValue(value)) return value;
  if (isBlankElement(value)) return 0;
  return value === "" ? null : value;
};

/** One argument: a range as rows of cells, anything else — a single cell included — as its value. */
function argumentValue(arg: string, context: FunctionContext): ArgumentValue {
  if (RANGE.test(arg)) return rangeRows(arg, context);
  if (answersTable(arg) && context.getRangeGrid) return tableRows(context.getRangeGrid(arg));
  // Read like a range's cells, so a blank one is null here too rather than the 0 a formula reads.
  if (SINGLE_CELL.test(arg)) return toJsonCell(cellsReader(context)(arg)[0] ?? "");
  return toJsonCell(context.evaluateFormula(arg));
}

/** The table a spilling call answers, as rows of cells; an error cell stops the call, as in a range. */
function tableRows(table: CellValue[][]): JsonCell[][] | SpreadsheetError {
  if (table.reduce((count, row) => count + row.length, 0) > MAX_ARGUMENT_CELLS) return VALUE_ERROR;
  const rows = table.map((row) => row.map(toJsonCell));
  const failed = rows.flat().find(isSpreadsheetErrorValue);
  return failed ?? rows.map((row) => row.filter((cell): cell is JsonCell => !isSpreadsheetErrorValue(cell)));
}

/** The reader that keeps a blank cell as "" where the host offers one. */
const cellsReader = (context: FunctionContext) => context.getRangeValuesKeepingBlanks ?? context.getRangeValuesRaw ?? context.getRangeValues;

/** The cells `reference` names, row by row, read one by one so a cell past the sheet's last
 *  column still takes its place (as null) and every row is as wide as the range. */
function rangeRows(reference: string, context: FunctionContext): JsonCell[][] | SpreadsheetError {
  const bang = reference.lastIndexOf("!");
  const sheetPrefix = bang >= 0 ? reference.slice(0, bang + 1) : "";
  const area = rangeOrCellArea(reference.slice(bang + 1));
  if (area && areaSize(area) > MAX_ARGUMENT_CELLS) return VALUE_ERROR;
  const coords = area ? areaCells(area) : [];
  const read = cellsReader(context);
  const rows = new Map<number, JsonCell[]>();
  for (const { row, col } of coords) {
    const cell = toJsonCell(read(`${sheetPrefix}${indexToColumn(col)}${row + 1}`)[0] ?? "");
    if (isSpreadsheetErrorValue(cell)) return cell;
    rows.set(row, [...(rows.get(row) ?? []), cell]);
  }
  return Array.from(rows.values());
}
