// Danish: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Ladere",
    adminChargersSearch: "Søg",
    adminChargersSearchLabel: "Laderens ID, navn, operatør eller adresse",
    adminChargersSearchButton: "Søg",
    adminChargersPrices: "Priser",
    adminChargersChanges: "Prisændringer",
    adminChargersBack: "Alle ladere",
    adminChargerOperator: "Operatør",
    adminChargerAddress: "Adresse",
    adminChargerSources: "Kilder",
    adminChargerStatus: "Status",
    adminChargerPower: "Maks. effekt",
    adminChargerUnnamed: "Ladestander uden navn",
    adminChargerAccess: "Adgang",
    adminChargerCost: "Pris",
    adminChargerPoints: "Ladepunkter",
    adminChargerConnectors: "Stik",
    adminChargerLocation: "Placering",
    adminChargerOpenOnMap: "Åbn i EV Maps",
    adminChargerTabs: "Laderens data",
    adminChargerTabPrices: "Priser",
    adminChargerTabReports: "Rapporter",
    adminChargerTabUnavailability: "Utilgængelighed",
    adminChargerTabAlerts: "Prisadvarsler",
  },
  messages: {
    adminChargersNotLoaded: "Laderne kunne ikke indlæses. Prøv igen.",
    adminChargersHint: "Find en lader efter ID, navn, operatør eller adresse.",
    adminChargersFound: "Ladere, der matcher “{query}”: {count}",
    adminChargersNoMatches: "Ingen ladere matcher “{query}”.",
    adminChargersNoFilterMatches: "Ingen ladere matcher disse filtre.",
    adminChargerGone: "Ingen kilde viser laderen nu: dens data ligger under dens ID.",
    adminChargerNoPrices: "Laderens kilder har ingen priser.",
  },
};

export { adminChargers };
