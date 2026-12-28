// Prints the release notes for a tag, or fails when the tag, package.json and the ChangeLog disagree:
// `tsx scripts/writeReleaseNotes.ts v1.2.3`.

import { readFileSync } from "node:fs";
import path from "node:path";
import { changelogSection, fullReleaseNotes, githubAnchor, relativeLinkTargets, RELEASE_NOTES_BUDGET, releaseNotes } from "./releaseNotes.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CHANGELOG = path.join(ROOT, "docs", "ChangeLog.md");
const REPOSITORY_URL = "https://github.com/receptron/agentcalc";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const isManifest = (value: unknown): value is { name: string; version: string } =>
  typeof value === "object" && value !== null && "name" in value && "version" in value && typeof value.name === "string" && typeof value.version === "string";

const tag = process.argv[2] ?? fail("usage: writeReleaseNotes.ts <tag>");
const manifest: unknown = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
if (!isManifest(manifest)) fail("package.json has no name or version");
if (tag !== `v${manifest.version}`) fail(`tag ${tag} does not match package.json's version: expected v${manifest.version}`);
const section = changelogSection(readFileSync(CHANGELOG, "utf8"), manifest.version) ?? fail(`${CHANGELOG} has no "## ${manifest.version}" section`);
const relative = relativeLinkTargets(section);
if (relative.length > 0)
  fail(
    `the ${manifest.version} section links ${relative.map((target) => `"${target}"`).join(", ")}: write each link inline, as an absolute URL, which resolves on the release page too`,
  );
// Reported on stderr, not as a failure: the release workflow writes stdout into the notes and still publishes.
if (fullReleaseNotes(section, manifest.name, manifest.version).length > RELEASE_NOTES_BUDGET)
  console.error(`the ${manifest.version} notes exceed ${RELEASE_NOTES_BUDGET} characters; the release gets the entries that fit and a link to the ChangeLog`);
const changelogUrl = `${REPOSITORY_URL}/blob/${tag}/docs/ChangeLog.md#${githubAnchor(manifest.version)}`;
process.stdout.write(releaseNotes(section, manifest.name, manifest.version, changelogUrl));
