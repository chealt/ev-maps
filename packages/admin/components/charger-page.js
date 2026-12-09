// A charger's page in the Chargers admin (#534), /{lang}/admin/chargers/charger/?id=,
// which the admin lists link a charger's name to.
const chargerPageUrl = (lang, id, tab) =>
  `/${lang}/admin/chargers/charger/?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

// A charger on the map (#590): the map page centers on ?lat=&lng= and opens
// ?charger='s details (packages/app components/google-map/charger-url.js).
const mapChargerUrl = (lang, { id, location }) =>
  `/${lang}/?${new URLSearchParams({
    charger: id,
    lat: location.lat.toFixed(5),
    lng: location.lng.toFixed(5),
  })}`;

export { chargerPageUrl, mapChargerUrl };
