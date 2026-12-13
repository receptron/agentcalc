// The pure half of the release notes: a version's ChangeLog section, and the notes built from it.

// A level-two ATX heading: up to three spaces of indent, as Markdown allows.
const SECTION_HEADING = /^ {0,3}## +(.*?)\s*$/;
const headingText = (line: string): string | null => SECTION_HEADING.exec(line)?.[1] ?? null;

/** The body of `## <version>` in a ChangeLog, blank lines at either end dropped; null when there is no such section or it is empty. */
export const changelogSection = (changelog: string, version: string): string | null => {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => headingText(line) === version);
  if (version === "" || start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => headingText(line) !== null);
  const body = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
  return body === "" ? null : body;
};

// An inline link's or image's target, and a reference definition's; the start of it, up to a space, `)` or `>`.
const INLINE_TARGET = /\]\(\s*<?([^\s)>]*)/g;
const REFERENCE_TARGET = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]*)/gm;
const ABSOLUTE_OR_ANCHOR = /^(?:[a-z][a-z0-9+.-]*:|#)/i;

/** The link targets a release page could not resolve: every one not written as an absolute URL or an anchor. Errs on the strict side. */
export const relativeLinkTargets = (section: string): string[] =>
  [...section.matchAll(INLINE_TARGET), ...section.matchAll(REFERENCE_TARGET)]
    .map((match) => match[1] ?? "")
    .filter((target) => !ABSOLUTE_OR_ANCHOR.test(target));

/** The release notes: the version's ChangeLog section, then the npm link. */
export const releaseNotes = (section: string, packageName: string, version: string): string =>
  [section, "", `📦 npm: [\`${packageName}@${version}\`](https://www.npmjs.com/package/${packageName}/v/${version})`, ""].join("\n");
