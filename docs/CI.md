# CI

Only **artifacts** and standalone packages get a workflow. An artifact is
something this repo builds and ships, such as the app deployed to Cloudflare.
A standalone package is built and consumed by itself, so nothing else can
run its checks. Each workflow includes everything its artifact or package
needs from CI.

- Don't add workflows for checks that aren't an artifact or a standalone
  package. For example, there is no workflow for linting Markdown in general.
  A Markdown lint workflow would only make sense if the linter itself were an
  artifact we build and ship.
- Packages that support an artifact, such as `packages/dev-config` and
  `packages/biome-plugin-css-units`, don't get their own workflow. Instead,
  the artifact's workflow runs when they change.
- A standalone package that no artifact ships gets its own workflow.
- Name the workflow after the artifact or package (`packages/app` uses
  `app.yml`, `packages/worker` uses `worker.yml`). Every artifact is its own
  package (see
  [Monorepo Packages](DEVELOPMENT_GUIDELINES.md#monorepo-packages)), so every
  Worker gets its own package and workflow.
- Run it for every push and pull request, and list the artifact, everything it
  depends on (e.g. `packages/dev-config`, the root `package.json` and
  `bun.lock`) and the workflow file itself in its `Detect app changes` job.
  Don't put `paths` filters on the triggers: required checks would never
  report for other changes, and those pull requests couldn't be merged.
- Run the artifact's own scripts with `working-directory` set to its package.
- Scheduled work goes in a workflow of its own, named after what it does, that
  starts the artifact's workflow (`workflow_dispatch`) instead of copying its
  jobs. Don't add `schedule` triggers to an artifact's workflow.

## Workflows

| Workflow     | Artifact or package | Jobs                                                                          |
| ------------ | ------------------- | ----------------------------------------------------------------------------- |
| `app.yml`    | `packages/app`      | JS lint, CSS lint, format check, build, Playwright tests, test report, deploy |
| `worker.yml` | `packages/worker`   | JS lint, format check, unit tests (`bun test`), bundle                        |

Both `app.yml` and `worker.yml` also lint and format-check `packages/tiles`,
which they share. `worker.yml` also checks `packages/notifications-worker` (lint,
format check, unit tests, bundle), the Worker that sends the emails.
`app.yml` also lints and format-checks `packages/ui`, the generic UI
components the app's pages use.

| Workflow      | Schedule             | What it does                                               |
| ------------- | -------------------- | ---------------------------------------------------------- |
| `refresh.yml` | Mondays at 03:00 UTC | Runs `app.yml` on `main`, which rebuilds the country pages |

`osm-cells.yml` has no schedule (GitHub's cron is unreliable); it runs by
hand or when the Worker starts it. It builds the OpenStreetMap import's cell
files from Geofabrik extracts with osmium and
`packages/worker/scripts/osm-cells.js`, and uploads them to the
`ev-maps-osm` R2 bucket (see [Deployment](DEPLOYMENT.md)).

`e2e-map-check.yml` runs on every pull request, so it can be a required
check; when the pull request changes nothing under `packages/` (or the
check), it passes without running the model. Otherwise it asks an LLM
(pi, through DeepSeek, with tools that only read) whether the pull request
leaves `packages/app/e2e-domains.json` right:

- new app files are in the domain whose specs test them;
- code that other domains now use is in theirs too;
- no path is left matching nothing.

The unit tests check the mechanical part: every spec the map names exists,
and every spec is in a domain. This check covers what needs reading the
code.

Its report is one comment on the pull request, updated on every push. The
check fails when the report ends in `VERDICT: UPDATE NEEDED`. The prompt
is `.github/e2e-map-check.md`. The workflow adds the pull request's
changed files, its diff (the first 60 KB) and the specs CI selected for it.

`css-sustainability-check.yml` works the same way for CSS: on every pull
request, running the model only when CSS (or the check, or
`docs/CSS_GUIDELINES.md`) changed. It reviews the CSS against the
[CSS Guidelines](CSS_GUIDELINES.md), comments its report and fails on
`VERDICT: CHANGES NEEDED`. The prompt is
`.github/css-sustainability-check.md`.

A run of `app.yml` started this way, or by hand, checks, builds and deploys
everything, without change detection. On `main` it deploys to production;
started on another branch, it doesn't deploy. Its `Build` job exports the
chargers from the production database for the country pages (except for pull
requests from forks, which build without them).

The lint, format, build and test jobs run in parallel; `Deploy` runs after all
of them pass. The Worker serves the app's build, so the two are deployed
together, by `app.yml`'s `Deploy` job from `packages/worker`. That's why
`app.yml` also runs when `packages/worker` changes. On production deploys,
the job deploys the notifications Worker (`packages/notifications-worker`) first.

A pull request that changed only those Worker packages runs just the
Playwright tests (the `@regression` ones, since the change is the Worker's).
The app's own checks and build skip their steps and pass in seconds, since
nothing they read changed: the app isn't built or checked from the Worker's
code. Only the repository-wide Markdown lint still runs. `main` still builds
the app, to deploy the two together, and so does a pull request with the
`deploy` label (adding a label is a run of its own).

After each production deploy, the `Release` job creates a GitHub release,
tagged with the date and time (`v2026.11.22-1705`, UTC). Its notes list the
pull requests merged since the previous release, grouped by kind (new
features, bug fixes, …), from their Conventional Commit titles
(`scripts/release-notes.js`). Changes that deploy nothing, such as docs, go
into the next release. The notes also link the run's Playwright,
accessibility and performance reports (in the admin area), with their
totals, so it waits for `Test report` too. To preview the notes:
`bun scripts/release-notes.js <previous tag>`.

The Playwright tests run in 7 shards in parallel (`Test shard 1/7` …), each
saving a blob report. The `Test` job, the required check, passes only if
every shard did. The `Test report` job merges the reports
(`playwright merge-reports`) into one HTML report, publishes it, and, on a
pull request, sets up the visual review. It runs next to `Deploy`, not
before it: assembling and uploading the videos and screenshots takes about
half a minute, and nothing the check or the deploy decides depends on it. A
run whose test report fails still creates no release. The config's
`fullyParallel` splits the shards by test, not by file, but Playwright hands
each shard a contiguous run of them, so a shard's time depends on which
specs it got: in run `50771559586` the five shards took 1m25 to 2m2, and
every run waited for the last. With seven, the slowest shard's tests are
203s instead of 295s, about 25s off a full run; more shards give little
more for another runner each. To change the number of shards, edit the
matrix in `app.yml`. Locally: `bunx playwright test --shard=1/7`.

Each shard caches Playwright's Chromium per Playwright version, so most
runs skip downloading it and only install its system libraries.

The Playwright HTML report, with videos of every test and traces of failures,
is uploaded as the `playwright-report` artifact, and published for the admin
area with a commit status linking to it; see
[Test reports](features/test-reports.md).

### Visual review

The `@ui` tests' screenshots are matched against `main`'s with Playwright's
own `toHaveScreenshot`, in the tests themselves: `captureUi`
(`packages/e2e/src/test.js`) does it for each moment it captures, when
`VISUAL_COMPARE` is set.

- On `main`, the test shards run with `--update-snapshots=all`, so the
  screenshots become the baselines. Each shard uploads its own to the reports
  bucket under the commit (`reports/ui-baseline/{sha}/`,
  `scripts/visual-baseline.js upload`), then a marker that it's done.
- A pull request compares with the `main` commit it's tested on: the first
  parent of the merge commit CI checks out. It never uses `main`'s latest
  run, which can be older than that commit (still running) or newer. Then a
  change merged to `main` in between would show up as the pull request's
  (#395).
  - When every shard of that commit has uploaded, the pull request's shards
    download its screenshots (`… download`, into
    `packages/app/visual-baseline/`, the config's `snapshotPathTemplate`).
  - A commit that changed nothing in the app's CI filter (e.g. docs or
    another workflow) skips its shards and uploads no baselines. Its
    screenshots are the same as its parent's, so `… download` walks its
    first parents back to the nearest commit with the same app files and
    complete baselines, and uses those.
  - Otherwise, e.g. while that commit's run is still going, or when a newer
    push to `main` replaced it, each shard checks out the commit
    (`git worktree`) and takes the screenshots itself: the same tests as
    "Run tests" with `--shard`, so only its own shard's `@ui` tests. A pull
    request that changes the tests or the Playwright config may move a test
    to another shard, so then a shard runs every selected `@ui` test
    instead. Either way it runs them with `--update-snapshots=all`, leaving
    out Playwright's "A snapshot doesn't exist" line for each one.
    If its tests fail and take none at all (main's own tests are broken,
    e.g. its dev server doesn't start), the shard fails instead of
    reporting every moment as new.
- The pull request's tests run with `--update-snapshots=none`. A moment that
  differs from `main`'s, or that `main` doesn't have, doesn't fail its test:
  `captureUi` marks it with a `visual-change` annotation, and Playwright
  attaches the expected, actual and diff images to the test in the report.
- After the report is published, `scripts/visual-review.js` sets the
  **Visual review** commit status, linking to the report: green when nothing
  changed, pending when something did. It also **comments the changes on the
  pull request**: for each, `main`'s screenshot and the pull request's side by
  side, the diff under them, and a link to the test in the report
  (`#?testId=…`). The images are published in the report's public `ui/`
  folder. A later run without changes updates the comment to say so.
- Before comparing, `captureUi` waits for animations and scrolling to stop.
  Tests end each captured moment at the same scroll position every run (see
  the Testing Guidelines), so a scroll-only difference is a real change.
- While it's pending, the **Visual approval** job waits on the
  `visual-review` environment, which requires a reviewer. Look at the
  report, then approve the job (**Review deployments** on the run): the
  status turns green, naming who approved.

**Visual review** is a required check, so a pull request whose screenshots
changed can't be merged until a person has approved the changes. A new push
compares again, so an approval covers only the screenshots it was given for.

When no app files changed, the Test job sets it green ("nothing to compare").

When nothing the app depends on changed (e.g. a docs-only pull request), the
checks still run so they report, but skip their steps and pass in seconds, and
nothing is deployed. If change detection fails, the checks fail instead of
skipping, because a skipped check counts as passed.

A newer commit on a pull request cancels the older runs. Runs on `main` are
never cancelled, so every app change gets deployed.

Checks that aren't part of an artifact, such as linting root Markdown, run
locally with `bun run lint` and `bun run format:check`.

The secrets and variables CI needs are listed in
[Deployment](DEPLOYMENT.md#github-secrets-and-variables).

On pull requests, the test shards run only the end-to-end tests related to
what changed, and the `@regression` tests; see
[Which Tests a Pull Request Runs](TESTING_GUIDELINES.md#which-tests-a-pull-request-runs).

## Merging Pull Requests

`merge-pr.yml` turns on squash auto-merge when a pull request to `main` is
opened, reopened or marked ready for review, so it merges once the required
checks pass, **Visual review** included. To keep one from merging, make it a
draft, or turn auto-merge off on the pull request. Pull requests from forks
are left out.

`main` requires branches to be up to date, and auto-merge doesn't update
them, so `update-prs.yml` does: after every push to `main` (or by hand) it
rebases the open pull requests to `main` that are behind, except drafts and
forks. When the rebase conflicts, the chealt harness resolves it with
`.github/update-prs.md`, and comments what it did. If it can't, the job
fails and the branch stays as it was.

A rebase is a new push: the checks run again, and changed screenshots need a
new approval. Pull your branch before you continue on it.

Both workflows use the `AI_ACTIONS_TOKEN` secret, because merges and pushes
made with `GITHUB_TOKEN` don't start other workflows.
