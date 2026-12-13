// Each entry's declarations, as a consumer's TypeScript resolves them through package.json `exports`, check with
// no error and no module typed as `any`. Run after `yarn build`: `yarn test:dist`.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const TESTS = fileURLToPath(new URL("./", import.meta.url))
  .split("\\")
  .join("/");
const CONSUMER = `${TESTS}consumer.ts`;
const CONSUMER_SOURCE = [
  'import { calculateWorkbook, errorCodeOf, formatNumber, tokenizeFormula, type CellValue, type SheetData } from "agentcalc";',
  'import { calculateWith, loadCustomFunctions, type CustomFunctions } from "agentcalc/custom-functions";',
  'import { isRegisteredFunction } from "agentcalc/internal/functionList";',
  'const sheets: SheetData[] = [{ name: "S", data: [[{ v: 1 }, { v: "=A1*2" }]] }];',
  "const value: CellValue | undefined = calculateWorkbook(sheets)[0]?.data[0]?.[1];",
  'const functions: Promise<CustomFunctions> = loadCustomFunctions(sheets.map((sheet) => ({ ...sheet, functions: [{ name: "ONE", params: [], body: "return 1;" }] })));',
  'export const used = [value, errorCodeOf(value), formatNumber(1, "0"), tokenizeFormula("=1"), calculateWith, functions, isRegisteredFunction];',
].join("\n");
const BASE_OPTIONS: ts.CompilerOptions = { strict: true, noImplicitAny: true, target: ts.ScriptTarget.ES2022, noEmit: true, types: [] };
// A bundler's resolution, and Node's own, which wants every relative specifier in a declaration to name its file.
const RESOLUTIONS: readonly (readonly [string, ts.CompilerOptions])[] = [
  ["bundler", { ...BASE_OPTIONS, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }],
  ["nodenext", { ...BASE_OPTIONS, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext }],
];

/** The messages TypeScript gives for the consumer and every declaration file it reads. */
function consumerDiagnostics(options: ts.CompilerOptions): string[] {
  const host = ts.createCompilerHost(options);
  const { getSourceFile } = host;
  host.getSourceFile = (fileName, languageVersion, ...rest) =>
    fileName === CONSUMER ? ts.createSourceFile(fileName, CONSUMER_SOURCE, languageVersion, true) : getSourceFile(fileName, languageVersion, ...rest);
  const { fileExists } = host;
  host.fileExists = (fileName) => fileName === CONSUMER || fileExists(fileName);
  const program = ts.createProgram({ rootNames: [CONSUMER], options, host });
  return ts
    .getPreEmitDiagnostics(program)
    .map((diagnostic) => `${diagnostic.file?.fileName ?? ""}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
}

describe("the built declarations", () => {
  RESOLUTIONS.forEach(([name, options]) => {
    it(`type a consumer of the main, custom-functions and internal entries without an error, under ${name} resolution`, () => {
      assert.deepEqual(consumerDiagnostics(options), []);
    });
  });
});
