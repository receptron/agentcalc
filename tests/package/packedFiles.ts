// What `npm pack` puts in the tarball: the README's relative links and every export target must be in it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";

interface PackEntry {
  files: { path: string }[];
}
const isPackEntries = (value: unknown): value is PackEntry[] =>
  Array.isArray(value) && value.every((entry: unknown) => typeof entry === "object" && entry !== null && Array.isArray(Reflect.get(entry, "files")));

function packedPaths(): Set<string> {
  const output = execFileSync(NPM, ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" });
  const parsed: unknown = JSON.parse(output);
  if (!isPackEntries(parsed)) throw new Error(`npm pack --json in ${ROOT} gave no file list`);
  return new Set(parsed.flatMap((entry) => entry.files.map((file) => file.path)));
}

function readmeTargets(): string[] {
  const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
  return [...readme.matchAll(/\]\(([^)#\s]+)\)/g)].map((match) => match[1]).filter((target) => !/^[a-z]+:/i.test(target));
}

function exportTargets(): string[] {
  const exportsField: unknown = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).exports;
  const strings = (value: unknown): string[] =>
    typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.values(value).flatMap(strings) : [];
  return strings(exportsField)
    .filter((target) => !target.includes("*"))
    .map((target) => target.replace(/^\.\//, ""));
}

describe("the packed tarball", () => {
  const packed = packedPaths();
  it("holds every file the README links to", () => {
    assert.deepEqual(
      readmeTargets().filter((target) => !packed.has(target)),
      [],
    );
  });
  it("holds every file the exports map names", () => {
    assert.deepEqual(
      exportTargets().filter((target) => !packed.has(target)),
      [],
    );
  });
});
