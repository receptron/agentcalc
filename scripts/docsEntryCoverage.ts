// Every package export is either built into the API reference from a TypeDoc entry point, or said to be outside it.

/** How a package export is covered: by a TypeDoc entry point, or outside the reference for a stated reason. `types` is the
 *  declaration file the export names, so an entry moved to another file is noticed. */
export type EntryCoverage = { readonly documentedBy: string; readonly types: string } | { readonly outsideReference: string; readonly types?: string };

/** Each package export's key, with the declaration file it names (undefined when it names none). */
export type ExportTargets = Readonly<Record<string, string | undefined>>;

const documentedEntries = (coverage: Readonly<Record<string, EntryCoverage>>): Map<string, string> => {
  const documented = new Map<string, string>();
  Object.entries(coverage).forEach(([key, entry]) => {
    if ("documentedBy" in entry) documented.set(key, entry.documentedBy);
  });
  return documented;
};

const unclassifiedExports = (exportKeys: readonly string[], coverage: Readonly<Record<string, EntryCoverage>>): string[] =>
  exportKeys
    .filter((key) => !(key in coverage))
    .map((key) => `${key} is a package export no one classified: give it a TypeDoc entry point, or say why it is outside the reference`);

const staleClassifications = (exportKeys: readonly string[], coverage: Readonly<Record<string, EntryCoverage>>): string[] =>
  Object.keys(coverage)
    .filter((key) => !exportKeys.includes(key))
    .map((key) => `${key} is classified but is not a package export`);

const missingEntryPoints = (documented: Map<string, string>, entryPoints: readonly string[]): string[] =>
  [...documented]
    .filter(([, source]) => !entryPoints.includes(source))
    .map(([key, source]) => `${key} is documented by ${source}, which is not a TypeDoc entry point`);

const expectedTypes = (entry: EntryCoverage): string | undefined => ("types" in entry ? entry.types : undefined);

const movedTargets = (exportTargets: ExportTargets, coverage: Readonly<Record<string, EntryCoverage>>): string[] =>
  Object.entries(coverage)
    .filter(([key, entry]) => key in exportTargets && expectedTypes(entry) !== undefined && exportTargets[key] !== expectedTypes(entry))
    .map(
      ([key, entry]) => `${key} names ${exportTargets[key] ?? "no declaration file"}, not ${expectedTypes(entry) ?? ""}: classify the entry where it now is`,
    );

const orphanEntryPoints = (documented: Map<string, string>, entryPoints: readonly string[]): string[] => {
  const sources = new Set(documented.values());
  return entryPoints.filter((entry) => !sources.has(entry)).map((entry) => `${entry} is a TypeDoc entry point of no package export`);
};

/** What keeps the package exports and the TypeDoc entry points from matching `coverage`; empty when they match. */
export function entryCoverageProblems(
  exportTargets: ExportTargets,
  entryPoints: readonly string[],
  coverage: Readonly<Record<string, EntryCoverage>>,
): string[] {
  const exportKeys = Object.keys(exportTargets);
  const documented = documentedEntries(coverage);
  return [
    ...unclassifiedExports(exportKeys, coverage),
    ...staleClassifications(exportKeys, coverage),
    ...movedTargets(exportTargets, coverage),
    ...missingEntryPoints(documented, entryPoints),
    ...orphanEntryPoints(documented, entryPoints),
  ];
}

const REACHED_HEADING = "Reached by these signatures and not exported by name:";
const DECLARED_NAME = /^(?:const|let|var|function|interface|type|class|enum)\s+([A-Za-z_$][\w$]*)/;

const fencedBlockAfter = (lines: readonly string[], headingIndex: number): string[] => {
  const open = lines.indexOf("```ts", headingIndex);
  const close = open < 0 ? -1 : lines.indexOf("```", open + 1);
  return open < 0 || close < 0 ? [] : lines.slice(open + 1, close);
};

/** The names an API report lists as reached by a public signature yet not exported, across every entry. */
export function reachedNotExportedNames(report: string): string[] {
  const lines = report.split("\n");
  return lines
    .flatMap((line, index) => (line === REACHED_HEADING ? fencedBlockAfter(lines, index) : []))
    .flatMap((line) => DECLARED_NAME.exec(line)?.[1] ?? [])
    .sort();
}
