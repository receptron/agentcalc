# Release notes that fit GitHub's release body (#930)

The `v1.5.0` release job failed: `gh release create` refused the notes, as the `## 1.5.0` ChangeLog section is longer
than GitHub's release-body limit.

## Plan

- `scripts/releaseNotes.ts`: name the limit (`GITHUB_RELEASE_BODY_LIMIT`) and a budget kept below it
  (`RELEASE_NOTES_BUDGET`). Notes within the budget stay exactly as before (`fullReleaseNotes`). Past it, the notes
  are a pointer to the full section in `docs/ChangeLog.md` at the tag, the whole top-level entries from the top that
  fit (`leadingEntries`, which never cuts inside an entry or a fenced block), and the npm link.
- The fence tracking that `changelogSection` uses is lifted into `linesInFences`, so entries and headings agree on
  what a fence is.
- `scripts/writeReleaseNotes.ts`: build the ChangeLog link (`githubAnchor` for the section's anchor), and say on
  stderr when the full notes are over the budget; still exit 0 and print the notes the workflow uses.
- RELEASING.md: the budget, and what the local check reports.

## Verification

- Old and new modules side by side: `changelogSection` over generated ChangeLogs, and the notes of every section on
  `main`; the sections within the budget give identical notes.
- Unit tests in `tests/build/test_releaseNotes.ts`: within / exactly at / past the budget, the empty section, cuts at
  entry boundaries only, and a long section that comes out within the budget.
- `yarn tsx scripts/writeReleaseNotes.ts v1.5.0` exits 0 with notes within the budget.

No ChangeLog entry: release tooling is internal, as with the PR that added it.
