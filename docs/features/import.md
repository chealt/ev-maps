# Import

## Import

Every 15 minutes, the Worker's scheduled handler
(`packages/worker/src/import/`) works through due import jobs: Open Charge
Map one country per job (Eastern Europe first; only openly licensed data providers)
and OpenStreetMap one 1°×1° cell of Eastern Europe per job.
Each area is refreshed weekly; chargers a source no longer lists are
removed. Every charger keeps its source and license.

OpenStreetMap cells come from the `OSM` R2 bucket: a `manifest.json` with
the OSM data's `timestamp`, and one `cells/<south>,<west>.json` per cell
whose `chargers` are Overpass-like elements. A missing manifest or cell
file is an import error, so the cell keeps its chargers; a cell whose data
is older than its last import is skipped. While the bucket isn't bound,
the cells come from Overpass.

## Countries

Open Charge Map gives each charger's country; OpenStreetMap
chargers get it from their location, with
[country-coder](https://github.com/rapideditor/country-coder).
