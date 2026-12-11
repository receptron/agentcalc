// The engine's published entries and their report as the sources stand now.

import ts from "typescript";
import { fileURLToPath } from "node:url";
import { posix } from "node:path";
import { publicApiReport, type PublicEntry } from "./publicApiReport.ts";

// Forward slashes on every platform, as the compiler names its files.
const REPOSITORY_ROOT = posix.join(
  posix.dirname(
    fileURLToPath(import.meta.url)
      .split("\\")
      .join("/"),
  ),
  "..",
  "..",
);
const SOURCE_ROOT = posix.join(REPOSITORY_ROOT, "src");

/** The file the report is kept in, reviewed with every change to the public surface. */
export const ENGINE_API_REPORT_PATH = posix.join(REPOSITORY_ROOT, "docs", "engine.api.md");

/** The engine's entries, as package.json `exports` publishes them. */
const ENGINE_ENTRIES: readonly PublicEntry[] = [
  { subpath: "@gui-chat-plugin/spreadsheet/engine", file: posix.join(SOURCE_ROOT, "engine", "publicApi.ts") },
  { subpath: "@gui-chat-plugin/spreadsheet/engine/custom-functions", file: posix.join(SOURCE_ROOT, "engine", "publicCustomFunctions.ts") },
];

/** The compiler options the package builds with. */
function buildOptions(): ts.CompilerOptions {
  const configPath = posix.join(REPOSITORY_ROOT, "tsconfig.json");
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error) throw new Error(`${configPath}: ${ts.flattenDiagnosticMessageText(read.error.messageText, "\n")}`);
  return ts.parseJsonConfigFileContent(read.config, ts.sys, REPOSITORY_ROOT).options;
}

/** The report of the engine's public surface, from the sources as they are. */
export function currentEngineApiReport(): string {
  const program = ts.createProgram({ rootNames: ENGINE_ENTRIES.map((entry) => entry.file), options: { ...buildOptions(), noEmit: true } });
  return publicApiReport(ENGINE_ENTRIES, program, SOURCE_ROOT);
}
