// The pure half of the release notes: a version's ChangeLog section, and the notes built from it.

/** The body of `## <version>` in a ChangeLog, blank lines at either end dropped; null when there is no such section or it is empty. */
export const changelogSection = (changelog: string, version: string): string | null => {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `## ${version}`);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^## /.test(line));
  const body = (end === -1 ? rest : rest.slice(0, end)).join("\n").trim();
  return body === "" ? null : body;
};

/** A ChangeLog section's relative links pointed at the tag, so they still resolve from the release page. */
export const linksAtTag = (section: string, repositoryUrl: string, tag: string): string =>
  section.replace(/\]\((?![a-z]+:|#|\/)([^)]+)\)/g, (_match, target: string) => `](${repositoryUrl}/blob/${tag}/docs/${target})`);

/** The release notes: the version's ChangeLog section, then the npm link. */
export const releaseNotes = (section: string, packageName: string, version: string): string =>
  [section, "", `📦 npm: [\`${packageName}@${version}\`](https://www.npmjs.com/package/${packageName}/v/${version})`, ""].join("\n");
