// The engine's public surface is the one docs/engine.api.md records, and the report reads a surface the way a
// declaration file writes it: both directions, and the declarations it refuses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { ENGINE_API_REPORT_PATH, currentEngineApiReport } from "./engineApiReport.ts";
import { publicApiReport } from "./publicApiReport.ts";

const VIRTUAL_ROOT = "/virtual/src";
const ENTRY = `${VIRTUAL_ROOT}/entry.ts`;
const OPTIONS: ts.CompilerOptions = {
  strict: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
};

/** A program over in-memory files (path to text under VIRTUAL_ROOT), the library read from TypeScript's own. */
function virtualProgram(files: Readonly<Record<string, string>>): ts.Program {
  const host = ts.createCompilerHost(OPTIONS);
  const text = (fileName: string): string | undefined => files[fileName.replace(`${VIRTUAL_ROOT}/`, "")];
  const { getSourceFile, fileExists, readFile } = host;
  host.getSourceFile = (fileName, languageVersion, ...rest) => {
    const source = text(fileName);
    return source === undefined ? getSourceFile(fileName, languageVersion, ...rest) : ts.createSourceFile(fileName, source, languageVersion, true);
  };
  host.fileExists = (fileName) => text(fileName) !== undefined || fileExists(fileName);
  host.readFile = (fileName) => text(fileName) ?? readFile(fileName);
  const { directoryExists } = host;
  host.directoryExists = (directory) =>
    directory.startsWith(VIRTUAL_ROOT) || "/virtual/".startsWith(`${directory}/`) || (directoryExists?.(directory) ?? false);
  const program = ts.createProgram({ rootNames: [ENTRY], options: OPTIONS, host });
  // Every file given is read, so no assertion passes on a module the program never resolved.
  assert.equal(program.getSourceFiles().filter((file) => file.fileName.startsWith(VIRTUAL_ROOT)).length, Object.keys(files).length);
  return program;
}

const reportOf = (files: Readonly<Record<string, string>>): string => publicApiReport([{ subpath: "pkg", file: ENTRY }], virtualProgram(files), VIRTUAL_ROOT);

describe("the engine's public surface", () => {
  it("is the one docs/engine.api.md records; after a deliberate change run `yarn api:report` and commit the file", () => {
    // Compared line by line, so a failure shows the lines that differ rather than the whole report.
    const recorded = readFileSync(ENGINE_API_REPORT_PATH, "utf8").split("\r\n").join("\n");
    assert.deepEqual(currentEngineApiReport().split("\n"), recorded.split("\n"));
  });
});

const shapes = (member: string): string =>
  `class Base { ${member}(): string { return ""; } }\ninterface Shape { ${member}: number }\ninterface Bound { ${member}: boolean }\nexport class Child<T extends Bound> extends Base implements Shape { ${member} = 1 as number; constructor(readonly bound: T) { super(); } }`;

const MODULE = [
  "export interface Shape { size: Size; label?: string }",
  "interface Size { width: number }",
  "export function area(shape: Shape, scale: number = 1): number { return shape.size.width * scale; }",
  "export const named = (shape: Shape): string => shape.label ?? '';",
  "export class Token { private secret = 1; readonly kind = 'token'; constructor(readonly code: string) {} text(): string { return this.code; } }",
].join("\n");

describe("publicApiReport", () => {
  it("prints signatures without bodies or default values, and the types they reach that are not exported", () => {
    const report = reportOf({ "entry.ts": 'export { area, named, type Shape } from "./shapes";\nexport type { Token } from "./shapes";', "shapes.ts": MODULE });
    assert.match(report, /function area\(shape: Shape, scale\?: number\): number;/);
    assert.match(report, /function named\(shape: Shape\): string;/);
    assert.match(
      report,
      /\/\/ type only\nclass Token \{\n {4}private secret;\n {4}readonly kind: "token";\n {4}constructor\(readonly code: string\);\n {4}text\(\): string;\n\}/,
    );
    assert.match(report, /not exported by name:\n\n```ts\ninterface Size \{\n {4}width: number;\n\}\n```/);
    assert.doesNotMatch(report, /return|\* scale/, "no body is printed");
  });

  it("changes when a published signature or a type it reaches changes", () => {
    const entry = 'export { area, type Shape } from "./shapes";';
    const before = reportOf({ "entry.ts": entry, "shapes.ts": MODULE });
    assert.notEqual(reportOf({ "entry.ts": entry, "shapes.ts": MODULE.replace("scale: number = 1", "scale: number") }), before);
    assert.notEqual(reportOf({ "entry.ts": entry, "shapes.ts": MODULE.replace("width: number", "width: number; height: number") }), before);
    assert.equal(
      reportOf({ "entry.ts": entry, "shapes.ts": MODULE.replace("shape.size.width * scale", "scale * shape.size.width") }),
      before,
      "a body is not the surface",
    );
  });

  it("marks a class published as a type only, and not one published as a value", () => {
    const token = "export class Token { constructor(readonly code: string) {} }";
    assert.match(reportOf({ "entry.ts": 'export type { Token } from "./token";', "token.ts": token }), /\/\/ type only\nclass Token/);
    assert.match(
      reportOf({ "entry.ts": 'export type { Token as Coin } from "./token";', "token.ts": token }),
      /\/\/ published as Coin\n\/\/ type only\nclass Token/,
    );
    assert.doesNotMatch(reportOf({ "entry.ts": 'export { Token } from "./token";', "token.ts": token }), /type only/);
  });

  it("walks the types a class extends, implements and constrains its parameters with", () => {
    const before = reportOf({ "entry.ts": 'export { Child } from "./shapes";', "shapes.ts": shapes("old") });
    assert.match(before, /class Base/);
    assert.match(before, /interface Shape/);
    assert.match(before, /interface Bound/);
    assert.notEqual(reportOf({ "entry.ts": 'export { Child } from "./shapes";', "shapes.ts": shapes("renamed") }), before);
  });

  it("walks a type reached through an import type", () => {
    const entry = 'export function f(): import("./hidden").Hidden { return { x: 1 }; }';
    const before = reportOf({ "entry.ts": entry, "hidden.ts": "export interface Hidden { x: number }" });
    assert.match(before, /interface Hidden \{\n {4}x: number;\n\}/);
    assert.notEqual(reportOf({ "entry.ts": entry, "hidden.ts": "export interface Hidden { y: string }" }), before);
  });
});

describe("publicApiReport", () => {
  it("prints an overloaded function by its overloads, whatever its implementation writes", () => {
    const overloads = "export function f(x: string): string;\nexport function f(x: number): number;\nexport function f(x: string | number) { return x; }";
    const report = reportOf({ "entry.ts": overloads });
    assert.match(report, /function f\(x: string\): string;\nfunction f\(x: number\): number;\n```/);
  });

  it("changes when a name is published under another name", () => {
    const published = (alias: string): string =>
      reportOf({ "entry.ts": `export type { Shape as ${alias} } from "./shapes";`, "shapes.ts": "export interface Shape { x: number }" });
    assert.match(published("PublicShape"), /\/\/ published as PublicShape\ninterface Shape \{/);
    assert.notEqual(published("PublicShape"), published("OtherName"));
    assert.doesNotMatch(reportOf({ "entry.ts": "export interface Shape { x: number }" }), /published as/);
  });

  it("names no reached type when every type is exported, and an entry with no exports", () => {
    assert.match(reportOf({ "entry.ts": "export interface Only { a: number }" }), /not exported by name: none\./);
    assert.match(reportOf({ "entry.ts": "export {};" }), /## pkg\n\n```ts\n```/);
  });

  it("refuses a published function whose types are inferred, and a file that is not in the program", () => {
    assert.throws(
      () => reportOf({ "entry.ts": "export const loose = (value: number) => value;" }),
      /loose: the public surface writes every type; missing for its return type/,
    );
    assert.throws(() => reportOf({ "entry.ts": "export function loose(value): number { return value; }" }), /missing for value/);
    const hidden = "interface Hidden { a: number }\nconst make = (): Hidden => ({ a: 1 });\n";
    assert.throws(() => reportOf({ "entry.ts": `${hidden}export const value = make();` }), /value: the public surface writes every type/);
    assert.throws(() => reportOf({ "entry.ts": `${hidden}export class Holder { readonly held = make(); }` }), /held: the public surface writes every type/);
    assert.match(
      reportOf({ "entry.ts": 'export const LIST = ["a", 1] as const;\nexport const KEYED = { key: "v" } as const;' }),
      /const LIST: readonly \["a", 1\];/,
    );
    assert.throws(
      () => publicApiReport([{ subpath: "pkg", file: "/virtual/src/absent.ts" }], virtualProgram({ "entry.ts": "export {};" }), VIRTUAL_ROOT),
      /not a module of the program/,
    );
  });
});
