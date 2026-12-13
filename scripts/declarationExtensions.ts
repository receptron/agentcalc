/**
 * Relative specifiers in emitted declarations, given the extension Node's ESM resolution needs: the sources import
 * `./parser`, which bundler resolution reads but `moduleResolution: nodenext` refuses in a `"type": "module"` package.
 */

/** Whether a declaration file exists at the path (without extension) a specifier points to. */
export type DeclarationExists = (pathWithoutExtension: string) => boolean;

const RELATIVE_SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.{1,2}\/[^"']*)\2/g;

/** `spec` with `.js` or `/index.js` added; unchanged when it already names a file or names nothing found. */
export function explicitSpecifier(spec: string, resolveFrom: (spec: string) => string, exists: DeclarationExists): string {
  if (/\.(js|cjs|mjs|json)$/.test(spec)) return spec;
  if (exists(resolveFrom(spec))) return `${spec}.js`;
  if (exists(resolveFrom(`${spec}/index`))) return `${spec}/index.js`;
  return spec;
}

/** The declaration text with every relative specifier made explicit. */
export function withExplicitExtensions(text: string, resolveFrom: (spec: string) => string, exists: DeclarationExists): string {
  return text.replace(
    RELATIVE_SPECIFIER,
    (_match, lead: string, quote: string, spec: string) => `${lead}${quote}${explicitSpecifier(spec, resolveFrom, exists)}${quote}`,
  );
}
