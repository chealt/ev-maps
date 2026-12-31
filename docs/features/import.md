# Import

## Import

Every 15 minutes, the Worker's scheduled handler
(`packages/worker/src/import/`) works through due import jobs: Open Charge
Map one country per job (Eastern Europe first; only openly licensed data providers)
and OpenStreetMap one 1°×1° cell of Eastern Europe per job.
Each area is refreshed weekly; chargers a source no longer lists are
removed. Every charger keeps its source and license.

OpenStreetMap cells come from the `OSM` R2 bucket, which the OSM cells
workflow (`.github/workflows/osm-cells.yml`) rebuilds weekly on a GitHub
runner: it downloads the Geofabrik country extracts that cover the region,
filters them with `osmium` to chargers and the
[nearby places](nearby-places.md)' kinds, and `scripts/osm-cells.js` splits
them into a `manifest.json` (the OSM data's `timestamp`, the cells and their
counts) and one `cells/<south>,<west>.json` per cell, with its `chargers`
(OSM JSON elements: `type`, `id`, `tags`, and a location or center) and
`places`. Each import run checks `manifest.json` once: when it is missing,
the `osm` and `amenities` sources are skipped for that run, with one Worker
error recorded and their queued jobs left untouched until the bucket is
populated. With the manifest present, a missing cell file is an error for
that cell alone, so the cell keeps its chargers; a cell whose data is older
than its last import is skipped.

The same cron keeps the bucket fresh (`src/import/osm-extract.js`): when
`manifest.json` was uploaded over a week ago (or is missing), it starts
the OSM cells workflow (`.github/workflows/osm-cells.yml`) through the
GitHub API, with the `OSM_WORKFLOW_TOKEN` secret (see
[Deployment](../DEPLOYMENT.md)). GitHub's `schedule` trigger is
unreliable, so the Cloudflare cron owns the scheduling and the GitHub
runner the processing. The last dispatch is kept in D1's
`source_metadata`; when the manifest still isn't newer seven hours after
a dispatch, the run failed or never started, and it dispatches again. From
the second miss in a row, each dispatch is also an admin error. Without
the bucket or the token, nothing is dispatched.

## Countries

Open Charge Map gives each charger's country; OpenStreetMap
chargers get it from their location, with
[country-coder](https://github.com/rapideditor/country-coder).
