// English: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Chargers",
    adminChargersSearch: "Search",
    adminChargersSearchLabel: "Charger ID, name, operator or address",
    adminChargersSearchButton: "Search",
    adminChargersPrices: "Prices",
    adminChargersChanges: "Price changes",
    adminChargersBack: "All chargers",
    adminChargerOperator: "Operator",
    adminChargerAddress: "Address",
    adminChargerSources: "Sources",
    adminChargerStatus: "Status",
    adminChargerPower: "Max power",
    adminChargerUnnamed: "Unnamed charger",
    adminChargerAccess: "Access",
    adminChargerCost: "Cost",
    adminChargerPoints: "Charging points",
    adminChargerConnectors: "Connectors",
    adminChargerLocation: "Location",
    adminChargerOpenOnMap: "Open on EV Maps",
    adminChargerTabs: "The charger's data",
    adminChargerTabPrices: "Prices",
    adminChargerTabReports: "Reports",
    adminChargerTabUnavailability: "Unavailability",
    adminChargerTabAlerts: "Price alerts",
  },
  messages: {
    adminChargersNotLoaded: "The chargers couldn't be loaded. Try again.",
    adminChargersHint: "Find a charger by its ID, name, operator or address.",
    adminChargersFound: "Chargers matching “{query}”: {count}",
    adminChargersNoMatches: "No chargers match “{query}”.",
    adminChargersNoFilterMatches: "No chargers match these filters.",
    adminChargerGone: "No source lists this charger now: its data is under its ID.",
    adminChargerNoPrices: "This charger's sources have no prices.",
  },
};

export { adminChargers };
