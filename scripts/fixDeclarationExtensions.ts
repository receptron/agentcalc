// Gives every relative specifier in dist/**/*.d.ts its explicit extension, after `tsc` writes them.

import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { withExplicitExtensions } from "./declarationExtensions.ts";

const DIST = path.resolve(import.meta.dirname, "..", "dist");
const files = globSync("**/*.d.ts", { cwd: DIST }).map((file) => path.join(DIST, file));
if (files.length === 0) throw new Error(`no declarations under ${DIST}; run tsc first`);
const changed = files.filter((file) => {
  const text = readFileSync(file, "utf8");
  const next = withExplicitExtensions(
    text,
    (spec) => path.resolve(path.dirname(file), spec),
    (base) => existsSync(`${base}.d.ts`),
  );
  if (next !== text) writeFileSync(file, next);
  return next !== text;
});
console.log(`made specifiers explicit in ${changed.length} of ${files.length} declaration files`);
