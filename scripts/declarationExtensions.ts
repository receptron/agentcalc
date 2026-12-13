import ts from "typescript";

/**
 * Relative specifiers in emitted declarations, given the extension Node's ESM resolution needs: the sources import
 * `./parser`, which bundler resolution reads but `moduleResolution: nodenext` refuses in a `"type": "module"` package.
 */

/** Whether a declaration file exists at the path (without extension) a specifier points to. */
export type DeclarationExists = (pathWithoutExtension: string) => boolean;

/** `spec` with `.js` or `/index.js` added; unchanged when it already names a file or names nothing found. */
export function explicitSpecifier(spec: string, resolveFrom: (spec: string) => string, exists: DeclarationExists): string {
  if (/\.(js|cjs|mjs|json)$/.test(spec)) return spec;
  if (exists(resolveFrom(spec))) return `${spec}.js`;
  if (exists(resolveFrom(`${spec}/index`))) return `${spec}/index.js`;
  return spec;
}

/** The declaration text with every relative specifier made explicit; the compiler's scanner finds them, so comments and string types stay. */
export function withExplicitExtensions(text: string, resolveFrom: (spec: string) => string, exists: DeclarationExists): string {
  const references = ts.preProcessFile(text, true, true).importedFiles.filter((reference) => /^\.{1,2}\//.test(reference.fileName));
  return references.reduceRight((rewritten, { fileName, pos }) => {
    const start = pos + 1;
    return `${rewritten.slice(0, start)}${explicitSpecifier(fileName, resolveFrom, exists)}${rewritten.slice(start + fileName.length)}`;
  }, text);
}
