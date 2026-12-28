// Starts the OSM cells workflow (.github/workflows/osm-cells.yml) through
// the GitHub API when the OSM bucket's manifest is over a week old. GitHub's
// `schedule` trigger is unreliable, so this cron owns the scheduling while
// the heavy processing stays on a GitHub runner.

import { EVERY_15_MINUTES } from "@ev-maps/admin/crons.js";
import { recordWorkerError } from "@ev-maps/admin/errors.js";
import { loadSourceMetadata, saveSourceMetadata } from "../source-metadata.js";

const HOUR_MS = 60 * 60 * 1000;
const STALE_AFTER_MS = 7 * 24 * HOUR_MS;
// A run may take up to six hours (its timeout in osm-cells.yml); without a
// newer manifest after that, it failed or never started.
const RETRY_AFTER_MS = 7 * HOUR_MS;
// Dispatches in a row without a newer manifest before each further one is
// an admin error.
const REPORT_AFTER_MISSES = 2;

const WORKFLOW = "osm-cells.yml";
const DISPATCH_URL = `https://api.github.com/repos/chealt/ev-maps/actions/workflows/${WORKFLOW}/dispatches`;
const MANIFEST_KEY = "manifest.json";
// Where the last dispatch is kept (the source_metadata table).
const STATE = { source: "osm", key: "extract-dispatch" };

// What to do, from the manifest's upload time (null when missing), the last
// dispatch's time and the dispatches since without a newer manifest:
// "fresh" (nothing), "due" (dispatch), "waiting" (a run may be going) or
// "retry" (dispatch again; `report` when it has missed too often).
const decideDispatch = ({ manifestTime, lastDispatchAt, misses = 0, now }) => {
  if (manifestTime !== null && now - manifestTime <= STALE_AFTER_MS) {
    return { action: "fresh", misses: 0 };
  }
  // Never dispatched, or the manifest came after the last dispatch: that
  // one worked, and a week has passed since.
  if (!lastDispatchAt || (manifestTime !== null && manifestTime >= lastDispatchAt)) {
    return { action: "due", misses: 0 };
  }
  if (now - lastDispatchAt < RETRY_AFTER_MS) {
    return { action: "waiting", misses };
  }
  return { action: "retry", misses: misses + 1, report: misses + 1 >= REPORT_AFTER_MISSES };
};

const dispatchWorkflow = async (token) => {
  const response = await fetch(DISPATCH_URL, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "ev-maps-worker",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main" }),
  });
  if (!response.ok) {
    throw new Error(`OSM workflow dispatch failed: ${response.status} ${await response.text()}`);
  }
};

// Runs only with the OSM bucket bound and the OSM_WORKFLOW_TOKEN secret set.
// `dispatch` is for tests.
const runExtractCheck = async (env, { now = Date.now(), dispatch = dispatchWorkflow } = {}) => {
  if (!env.OSM || !env.OSM_WORKFLOW_TOKEN) {
    return { action: "skipped" };
  }
  const manifest = await env.OSM.head(MANIFEST_KEY);
  const state = (await loadSourceMetadata(env.DB, STATE.source, STATE.key)) ?? {};
  const decision = decideDispatch({
    manifestTime: manifest ? manifest.uploaded.getTime() : null,
    lastDispatchAt: state.lastDispatchAt ?? null,
    misses: state.misses ?? 0,
    now,
  });
  if (decision.action === "waiting") {
    return decision;
  }
  if (decision.action === "fresh") {
    if (state.lastDispatchAt && state.misses) {
      await saveSourceMetadata(env.DB, STATE.source, STATE.key, { ...state, misses: 0 });
    }
    return decision;
  }
  if (decision.report) {
    await recordWorkerError(
      env,
      new Error(`OSM manifest still stale after ${decision.misses} workflow dispatches`),
      { context: "import: osm extract" }
    );
  }
  // Kept before dispatching: a failing dispatch is retried after
  // RETRY_AFTER_MS, not every run.
  await saveSourceMetadata(env.DB, STATE.source, STATE.key, {
    lastDispatchAt: now,
    misses: decision.misses,
  });
  await dispatch(env.OSM_WORKFLOW_TOKEN);
  console.log(`Import: dispatched the OSM cells workflow (${decision.action})`);
  return decision;
};

const jobs = [{ name: "osm-extract", cron: EVERY_15_MINUTES, run: (env) => runExtractCheck(env) }];

export { decideDispatch, jobs, runExtractCheck };
