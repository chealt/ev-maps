import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "pick-issue.sh");
const bin = mkdtempSync(join(tmpdir(), "pick-issue-"));

afterAll(() => rmSync(bin, { recursive: true, force: true }));

const issue = (number, author_association, priority) => ({
  number,
  author_association,
  issue_field_values: priority
    ? [{ issue_field_name: "Priority", single_select_option: { name: priority } }]
    : [],
});

// The issue scripts/pick-issue.sh picks when GitHub's search finds `items`:
// a fake `gh` answers both searches with them, through its --jq when given.
const pick = (items) => {
  const results = join(bin, "results.json");
  writeFileSync(results, JSON.stringify({ items }));
  const gh = join(bin, "gh");
  writeFileSync(
    gh,
    `#!/usr/bin/env bash
jq_filter=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--jq" ]; then jq_filter="$2"; shift; fi
  shift
done
if [ -n "$jq_filter" ]; then jq -c "$jq_filter" "${results}"; else cat "${results}"; fi
`
  );
  chmodSync(gh, 0o755);
  const run = Bun.spawnSync(["bash", script, "chealt/ev-maps"], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
  });
  expect(run.exitCode).toBe(0);
  return run.stdout.toString().trim();
};

describe("pick-issue.sh", () => {
  test("picks the highest priority, then the oldest", () => {
    expect(pick([issue(3, "OWNER", "High"), issue(1, "MEMBER"), issue(2, "OWNER", "High")])).toBe(
      "2"
    );
  });

  test("leaves out issues opened by anyone outside the repository", () => {
    expect(
      pick([
        issue(1, "NONE", "Urgent"),
        issue(2, "CONTRIBUTOR", "Urgent"),
        issue(3, "FIRST_TIME_CONTRIBUTOR"),
        issue(4, "COLLABORATOR", "Low"),
      ])
    ).toBe("4");
  });

  test("picks nothing when only outsiders opened issues", () => {
    expect(pick([issue(1, "NONE", "Urgent")])).toBe("");
  });
});
