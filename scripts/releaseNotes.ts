// The pure half of the release notes: a version's ChangeLog section, and the notes built from it.

// A level-two ATX heading: up to three spaces of indent, as Markdown allows.
const SECTION_HEADING = /^ {0,3}## +(.*?)\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// A closing fence carries nothing after its marker but spaces.
const CLOSING_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** Each line's heading text, or null for a line that is no heading or sits in a fenced code block. */
const headingsOutsideFences = (lines: string[]): (string | null)[] => {
  const state = { fence: "" };
  return lines.map((line) => {
    if (state.fence !== "") {
      const closing = CLOSING_FENCE.exec(line)?.[1];
      if (closing !== undefined && closing[0] === state.fence[0] && closing.length >= state.fence.length) state.fence = "";
      return null;
    }
    const marker = FENCE.exec(line)?.[1];
    if (marker !== undefined) {
      state.fence = marker;
      return null;
    }
    return SECTION_HEADING.exec(line)?.[1] ?? null;
  });
};

/** The body of `## <version>` in a ChangeLog, blank lines at either end dropped; null when there is no such section or it is empty. */
export const changelogSection = (changelog: string, version: string): string | null => {
  const lines = changelog.split(/\r?\n/);
  const headings = headingsOutsideFences(lines);
  const start = headings.indexOf(version);
  if (version === "" || start === -1) return null;
  const end = headings.findIndex((heading, index) => index > start && heading !== null);
  const body = lines
    .slice(start + 1, end === -1 ? lines.length : end)
    .join("\n")
    .trim();
  return body === "" ? null : body;
};

// An inline link's or image's target, and a reference definition's; the start of it, up to a space, `)` or `>`.
const INLINE_TARGET = /\]\(\s*<?([^\s)>]*)/g;
const REFERENCE_TARGET = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]*)/gm;
// An HTML attribute that names a URL, quoted or not.
const HTML_TARGET = /\b(?:href|src|action|poster|cite)\s*=\s*["']?([^"'\s>]*)/gi;
// A srcset lists several URLs; it is refused whole rather than parsed.
const SRCSET = /\b(srcset)\s*=/gi;
// A full or collapsed reference (`[text][label]`, `[text][]`) whose definition may lie outside the section; refused, use an inline link.
const REFERENCE_USE = /\](\[[^\]]*\])/g;
const ABSOLUTE_OR_ANCHOR = /^(?:[a-z][a-z0-9+.-]*:|#)/i;

/** The link targets a release page could not resolve: every one not written as an absolute URL or an anchor. Errs on the strict side. */
export const relativeLinkTargets = (section: string): string[] =>
  [
    ...section.matchAll(INLINE_TARGET),
    ...section.matchAll(REFERENCE_TARGET),
    ...section.matchAll(HTML_TARGET),
    ...section.matchAll(SRCSET),
    ...section.matchAll(REFERENCE_USE),
  ]
    .map((match) => match[1] ?? "")
    .filter((target) => !ABSOLUTE_OR_ANCHOR.test(target));

/** The release notes: the version's ChangeLog section, then the npm link. */
export const releaseNotes = (section: string, packageName: string, version: string): string =>
  [section, "", `📦 npm: [\`${packageName}@${version}\`](https://www.npmjs.com/package/${packageName}/v/${version})`, ""].join("\n");
