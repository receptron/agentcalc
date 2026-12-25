// Runs the report workflow's own script against a `gh` that answers from files and logs what it is asked to write,
// and checks that each scheduled workflow calls it.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

const WORKFLOWS = path.resolve(import.meta.dirname, "../../.github/workflows");
const REPORT_WORKFLOW = "report-scheduled-failure.yaml";
const REPORT_JOB = "report-failure";
const RUN_INDENT = " ".repeat(10);
const TITLE = "CI: scheduled run failed";
const RUN_URL = "https://example.test/actions/runs/1";
const MACOS_JOB = "Test (macos-latest, shard 3)";

interface Job {
  name: string;
  status: string;
  conclusion: string;
}

interface OpenIssue {
  number: number;
  title: string;
}

const readWorkflow = (file: string): string => fs.readFileSync(path.join(WORKFLOWS, file), "utf8").replaceAll("\r\n", "\n");

const reportScript = (): string => {
  const [, body] = readWorkflow(REPORT_WORKFLOW).split(/^ {8}run: \|\n/m);
  if (body === undefined) throw new Error(`no run block in ${REPORT_WORKFLOW}`);
  return body
    .split("\n")
    .map((line) => (line.startsWith(RUN_INDENT) ? line.slice(RUN_INDENT.length) : line))
    .join("\n");
};

const FAKE_GH = `gh() {
  local filter="" previous=""
  for argument in "$@"; do
    if [ "$previous" = "--jq" ]; then filter="$argument"; fi
    previous="$argument"
  done
  case "$1 $2" in
    "run view") jq -r "$filter" "$JOBS_FILE" ;;
    "issue list") jq -r "$filter" "$ISSUES_FILE" ;;
    *) printf '%s\\n' "$@" >> "$WRITES_FILE" ;;
  esac
}`;

const finished = (name: string, conclusion: string): Job => ({ name, status: "completed", conclusion });
const OWN_JOB: Job = { name: `${REPORT_JOB} / report`, status: "in_progress", conclusion: "" };
const GREEN = [finished("Lint, typecheck, build", "success"), finished("Test (ubuntu-latest, shard 1)", "success")];

// gh has its own jq, so a checkout may lack one; CI must not skip this quietly.
const cannotRun = process.platform === "win32" || (!process.env["CI"] && spawnSync("/bin/bash", ["-c", "command -v jq"]).status !== 0);

describe("the scheduled failure report", { skip: cannotRun }, () => {
  let dir = "";
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "report-scheduled-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const fileWith = (name: string, text: string): string => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    return file;
  };

  const report = (jobs: readonly Job[], openIssues: readonly OpenIssue[] = []): string[] => {
    const writes = fileWith("writes.txt", "");
    execFileSync("/bin/bash", ["--noprofile", "--norc", "-c", `${FAKE_GH}\n${reportScript()}`], {
      stdio: ["ignore", "ignore", "pipe"],
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "owner/repo",
        WORKFLOW_NAME: "CI",
        RUN_ID: "1",
        RUN_URL,
        JOBS_FILE: fileWith("jobs.json", JSON.stringify({ jobs: [...jobs, OWN_JOB] })),
        ISSUES_FILE: fileWith("issues.json", JSON.stringify(openIssues)),
        WRITES_FILE: writes,
      },
    });
    return fs.readFileSync(writes, "utf8").split("\n").filter(Boolean);
  };

  ["cancelled", "failure", "timed_out", "startup_failure"].forEach((conclusion) => {
    it(`files an issue naming a job that ended ${conclusion}, and only that job`, () => {
      const written = report([...GREEN, finished(MACOS_JOB, conclusion)]);
      assert.deepEqual(written.slice(0, 2), ["issue", "create"]);
      assert.ok(written.includes(TITLE));
      assert.ok(written.includes(RUN_URL));
      assert.deepEqual(
        written.filter((line) => line.startsWith("- ")),
        [`- ${MACOS_JOB}: ${conclusion}`],
      );
    });
  });

  it("names a job that never finished by its status", () => {
    assert.ok(report([...GREEN, { name: MACOS_JOB, status: "queued", conclusion: "" }]).includes(`- ${MACOS_JOB}: queued`));
  });

  it("writes nothing when every job succeeded or was skipped", () => {
    assert.deepEqual(report([...GREEN, finished("optional", "skipped")]), []);
  });

  it("comments on the open issue with exactly its title, and on no other", () => {
    const failed = [...GREEN, finished(MACOS_JOB, "cancelled")];
    assert.deepEqual(report(failed, [{ number: 7, title: TITLE }]).slice(0, 3), ["issue", "comment", "7"]);
    assert.deepEqual(report(failed, [{ number: 7, title: `Other ${TITLE}` }]).slice(0, 2), ["issue", "create"]);
  });
});

// The indented block of each job, by name.
const jobBlocks = (workflow: string): Map<string, string> => {
  const [, jobs] = workflow.split(/^jobs:\n/m);
  if (jobs === undefined) throw new Error("no jobs in the workflow");
  return new Map(
    jobs
      .split(/^(?= {2}[\w-]+:$)/m)
      .map((block): [string, string] => [/^ {2}([\w-]+):$/m.exec(block)?.[1] ?? "", block])
      .filter(([name]) => name !== ""),
  );
};

describe("every scheduled workflow", () => {
  const scheduled = fs.readdirSync(WORKFLOWS).filter((file) => /^ {2}schedule:$/m.test(readWorkflow(file)));

  it("is found", () => assert.ok(scheduled.includes("ci.yaml")));

  scheduled.forEach((file) => {
    it(`${file} calls the report after all its other jobs, whatever they ended as`, () => {
      const blocks = jobBlocks(readWorkflow(file));
      const block = blocks.get(REPORT_JOB) ?? "";
      const lines = block.split("\n");
      const needs = /^ {4}needs: \[(.*)\]$/m.exec(block)?.[1]?.split(", ") ?? [];
      assert.ok(lines.includes(`    uses: ./.github/workflows/${REPORT_WORKFLOW}`));
      assert.ok(lines.includes("    if: always() && github.event_name == 'schedule'"));
      assert.deepEqual(needs.sort(), [...blocks.keys()].filter((name) => name !== REPORT_JOB).sort());
    });
  });
});
