import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import {
  FIX_INSTRUCTION,
  REPORT_INSTRUCTION,
  configErrors,
  cronOf,
  workflowOf,
} from "./workflows.js";

const config = {
  cron: "daily",
  prompt: 'Upgrade the "outdated" packages',
  model: "claude-opus-5-5",
};

describe("the repository's workflows", () => {
  const directory = new URL("../../../.github/workflows/", import.meta.url);
  const uses = readdirSync(directory)
    .filter((file) => file.endsWith(".yml"))
    .flatMap((file) =>
      [
        ...readFileSync(new URL(file, directory), "utf8").matchAll(
          /^\s*(?:- )?uses:\s*(\S+)(.*)$/gm
        ),
      ].map(([, action, rest]) => ({ file, action, rest }))
    );

  test("pin every third-party action to a commit, with its version in a comment", () => {
    const thirdParty = uses.filter(({ action }) => !action.startsWith("actions/"));
    expect(thirdParty.length).toBeGreaterThan(0);
    const unpinned = thirdParty.filter(
      ({ action, rest }) => !/@[0-9a-f]{40}$/.test(action) || !/^ # v\d/.test(rest)
    );
    expect(unpinned).toEqual([]);
  });

  test("generate pinned actions too", () => {
    const workflow = workflowOf("security-audit", { ...config, fixes: {} });
    const actions = [...workflow.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)].map(
      ([, action]) => action
    );
    expect(
      actions.filter((action) => !action.startsWith("actions/") && !/@[0-9a-f]{40}$/.test(action))
    ).toEqual([]);
  });
});

describe("cronOf", () => {
  test("names a schedule, at a minute of its own", () => {
    expect(cronOf("upgrade-packages", "daily")).toMatch(/^\d{1,2} 6 \* \* \*$/);
    expect(cronOf("upgrade-packages", "hourly")).toMatch(/^\d{1,2} \* \* \* \*$/);
    expect(cronOf("upgrade-packages", "weekly")).toMatch(/^\d{1,2} 6 \* \* 1$/);
    expect(cronOf("a", "daily")).not.toBe(cronOf("b", "daily"));
    expect(cronOf("x", "15 3 * * 2")).toBe("15 3 * * 2");
  });
});

describe("configErrors", () => {
  test("accepts a complete config", () => {
    expect(configErrors("upgrade-packages", config)).toEqual([]);
  });

  test("says what's missing or wrong", () => {
    expect(configErrors("Bad Name", { ...config, cron: "sometimes", model: "" })).toEqual([
      "Bad Name: the file name must be lowercase letters, digits and dashes",
      "Bad Name: cron must be hourly, daily, weekly or a cron expression",
      "Bad Name: model is required",
    ]);
  });

  test("allows models through Radius only", () => {
    expect(configErrors("upgrade-packages", { ...config, provider: "radius" })).toEqual([]);
    expect(configErrors("upgrade-packages", { ...config, provider: "anthropic" })).toEqual([
      'upgrade-packages: models are used through Radius only; remove "provider"',
    ]);
  });
});

describe("configErrors of fixes", () => {
  test("accepts labels and a prefix, both optional", () => {
    const fixes = { labels: ["security"], prefix: "Security" };
    expect(configErrors("security-audit", { ...config, fixes })).toEqual([]);
    expect(configErrors("security-audit", { ...config, fixes: {} })).toEqual([]);
  });

  test("rejects bad ones", () => {
    expect(
      configErrors("security-audit", {
        ...config,
        fixes: { labels: "security", prefix: " " },
      })
    ).toEqual([
      "security-audit: fixes.labels must be a list of label names",
      "security-audit: fixes.prefix must be a pull request title prefix",
    ]);
  });
});

describe("workflowOf with fixes", () => {
  const workflow = workflowOf("security-audit", {
    ...config,
    fixes: { labels: ["security"], prefix: "Security" },
  });

  test("has pi fix one problem no open pull request fixes, without a findings file", () => {
    expect(workflow).toContain("  contents: write\n  pull-requests: write\n");
    expect(workflow).not.toContain("issues: write");
    expect(workflow).not.toContain("FINDINGS");
    expect(workflow).toContain(`FIX_INSTRUCTION: ${JSON.stringify(FIX_INSTRUCTION)}`);
    expect(FIX_INSTRUCTION).toContain("gh pr list --state open");
    // pi lists the open pull requests with the token.
    expect(workflow).toContain("GH_TOKEN: ${{ secrets.AI_ACTIONS_TOKEN || github.token }}");
  });

  test("opens a pull request a run, titled by pi's first line, with the labels", () => {
    expect(workflow).toContain(
      "uses: peter-evans/create-pull-request@3ffccacd46053766916f087ce41d627c0b8cf2d1 # v8.1.3"
    );
    expect(workflow).toContain("branch: ai/security-audit/${{ github.run_id }}");
    expect(workflow).toContain('title: "Security: ${{ steps.report.outputs.title }}"');
    expect(workflow).toContain('labels: "security"');
    expect(workflow).toContain("token: ${{ secrets.AI_ACTIONS_TOKEN || github.token }}");
  });
});

describe("workflowOf", () => {
  const workflow = workflowOf("upgrade-packages", config);

  test("runs pi with the prompt and model on the schedule", () => {
    expect(workflow).toContain(`- cron: "${cronOf("upgrade-packages", "daily")}"`);
    expect(workflow).toContain('--provider radius --model "claude-opus-5-5"');
    // The prompt, quoted for YAML, reaches pi through an environment variable.
    expect(workflow).toContain('PROMPT: "Upgrade the \\"outdated\\" packages"');
    // Through Radius, with its key, and no other provider's.
    expect(workflow).toContain("RADIUS_API_KEY: ${{ secrets.RADIUS_API_KEY }}");
    expect(workflow).not.toMatch(/ANTHROPIC|OPENAI|GEMINI/);
  });

  test("opens a pull request on a branch of its own", () => {
    expect(workflow).toContain("  contents: write\n  pull-requests: write\n");
    expect(workflow).toContain(
      "uses: peter-evans/create-pull-request@3ffccacd46053766916f087ce41d627c0b8cf2d1 # v8.1.3"
    );
    expect(workflow).toContain("branch: ai/upgrade-packages");
  });

  test("describes the pull request with pi's report of what it did", () => {
    // pi is asked for the report, and its output kept, with pipefail.
    expect(workflow).toContain(`REPORT_INSTRUCTION: ${JSON.stringify(REPORT_INSTRUCTION)}`);
    expect(workflow).toContain(`"$PROMPT"$'\\n\\n'"$REPORT_INSTRUCTION"`);
    expect(workflow).toContain('| tee "$RUNNER_TEMP/pi-report.md"');
    expect(workflow).toContain("shell: bash");
    // The description: the prompt quoted, then the report; no "made by"
    // line, the AI label says it.
    expect(workflow).not.toContain("Made by");
    expect(workflow).not.toContain("(AI action)");
    expect(workflow).toContain('cat "$RUNNER_TEMP/pi-report.md"');
    expect(workflow).toContain("body-path: ${{ runner.temp }}/pull-request-body.md");
    expect(workflow).not.toContain("body: ");
  });

  test("uses the repository's Node version", () => {
    expect(workflow).toContain("node-version-file: package.json");
  });

  test("says it's generated, from which config", () => {
    expect(
      workflow.startsWith(
        "# Generated by packages/ai-action-configs from configs/upgrade-packages.json."
      )
    ).toBe(true);
  });
});
