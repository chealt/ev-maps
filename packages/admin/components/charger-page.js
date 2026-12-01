// A charger's page in the Chargers admin (#534), /{lang}/admin/chargers/charger/?id=,
// which the admin lists link a charger's name to.
const chargerPageUrl = (lang, id, tab) =>
  `/${lang}/admin/chargers/charger/?id=${encodeURIComponent(id)}${tab ? `&tab=${tab}` : ""}`;

export { chargerPageUrl };
