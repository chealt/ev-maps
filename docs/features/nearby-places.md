# Places next to chargers

The import's `amenities` jobs
(`packages/worker/src/import/amenities.js`) read, per 1°×1° cell with
chargers, the cell's OpenStreetMap cafés, toilets, restaurants (and fast
food) and playgrounds (centers only) from its file in the OSM R2 bucket
(the same files as the OSM chargers; through the Overpass API, one query
per cell, while the bucket isn't bound; a missing file fails the job rather
than clearing the cell's places), and store a bit per kind within 150 m
in each charger's `amenities` column (`src/amenities.js`). The cells are
listed at most daily, as that reads every charger, and refreshed weekly like
the chargers; busy cells (at least 100 chargers) are imported first, so the
places show up where the chargers and the users are, not in coordinate
order. Tiles carry them as `amenities: ["coffee", ...]`; the details
list them with OpenStreetMap's credit, and signed in, the Filters dialog's
"Nearby" shows only chargers with every chosen kind (saved with the filters).
