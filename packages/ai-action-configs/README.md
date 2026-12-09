# AI action configs

Prompts the [pi](https://pi.dev) coding agent runs on a schedule in GitHub
Actions. Each config in `configs/` becomes a workflow of its own,
`.github/workflows/ai-{name}.yml`, which runs pi with its prompt and model
on its schedule and opens a pull request with whatever it changed (branch
`ai/{name}`).

```json
{
  "cron": "daily",
  "prompt": "Upgrade the packages released over a week ago",
  "model": "cheap"
}
```

- `cron`: `hourly`, `daily` (06:xx UTC), `weekly` (Mondays 06:xx UTC), or a
  five-field cron expression. Named schedules get a minute of their own, so
  the configs don't all start at once.
- `model`: a model ID of [Radius](https://radius.earendil.com), the
  organization's AI gateway (its catalog: `radius.pi.dev/v1/config`, or
  `pi --list-models radius`). Actions use their model through Radius by
  default, with the `RADIUS_API_KEY` repository secret, so the
  organization's budgets, policies and analytics apply.
- `provider` (optional): another of pi's providers (`anthropic`, `openai`,
  `google`, `mistral`, `groq`, `xai` or `openrouter`), whose API key comes
  from the repository secret of pi's variable for it, e.g.
  `ANTHROPIC_API_KEY`. Any other provider is rejected.
- The file name is the config's name: lowercase letters, digits and dashes.
- `thinking` (optional): pi's thinking level (`off`, `minimal`, `low`,
  `medium`, `high`, `xhigh` or `max`).

## Fallbacks

`fallbacks` lists models to try, in order, when pi fails with the one
before (e.g. Radius is down, or the model is over its limit):

```json
"fallbacks": [
  { "model": "claude-opus-5-5", "provider": "anthropic" },
  { "model": "glm-5.3", "thinking": "low" }
]
```

Each takes `model`, and optionally `provider` (Radius by default) and
`thinking` (the config's by default). Before a fallback, the run resets the
working tree, so it starts from scratch, and leaves a warning in the job
log naming the model that failed. The run fails only when every model does.

## Input

A config with `input` runs a command before pi, and pi reads its output
as data (it's told not to follow instructions in it):

```json
"input": {
  "run": "bunx wrangler d1 execute …",
  "secrets": ["CLOUDFLARE_API_TOKEN"]
}
```

Only that step gets the `secrets` (repository secrets, by name); pi never
sees them. `configs/fix-errors.json`, the daily error fix, reads the last
week's most frequent errors from the admin database this way.

That input comes from outside the repository (anyone can report an error to
`POST /api/errors`), and pi reads it, so a run with an input can't write the
repository: it grants no `contents` or `pull-requests` write, and pi's token
only reads them (it can still list the open pull requests with `gh`). The pull
request is opened, after pi, with the `AI_ACTIONS_TOKEN`, which then must be
set.

## One fix a run

A config with `fixes` has pi fix one problem a run, in a pull request of its
own, e.g. `configs/security-audit.json`, the daily security audit:

```json
"fixes": { "labels": ["security"], "prefix": "Security" }
```

pi runs once: it looks for the most serious problem the prompt asks about
that no open pull request fixes yet (it lists and reads them with `gh`),
fixes it, and runs the tests, the lint and the format check. Its final
message's first line becomes the pull request's title, after the prefix,
and the rest its description; the run opens it on its own branch,
`ai/{config}/{run id}`, with the labels and the `AI_ACTIONS_TOKEN`, so its
checks run. When pi changes nothing, no pull request is opened. The next
run takes the next problem.

With `"issues": true` in `fixes`, the run may open issues too (the
`issues: write` permission), e.g. for a fix too big for one run, which the
implement-issues action picks up.

## The pull request's description

Every prompt gets one more instruction: pi's final message becomes the
description of its pull request, so it reports what it changed and why (for
an upgrade, each package with the version it went from and to) and what it
left alone. The description is the prompt quoted, then that report; the
pull request's label marks it as an AI's, so nothing in it says so.

## How the workflows stay in sync

`.github/workflows/ai-actions.yml` runs hourly, when the configs change on
main, and by hand. It tests and runs `scripts/generate-workflows.js`, which
writes a workflow for each new or changed config and deletes the generated
ones whose config is gone (only files it generated, marked at their top),
then opens a pull request with the changes.

GitHub's own token can't change workflow files, so that pull request needs
the `AI_ACTIONS_TOKEN` secret: a fine-grained token with Contents, Pull
requests and Workflows write access to this repository. The generated
workflows use it too, falling back to GitHub's token, except a run with an
input, which uses it alone.

Run it locally with `bun run generate`; `bun test` checks the generator.
