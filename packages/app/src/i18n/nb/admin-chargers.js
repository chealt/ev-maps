// Norwegian Bokmål: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Ladere",
    adminChargersSearch: "Søk",
    adminChargersSearchLabel: "Laderens ID, navn, operatør eller adresse",
    adminChargersSearchButton: "Søk",
    adminChargersPrices: "Priser",
    adminChargersChanges: "Prisendringer",
    adminChargersBack: "Alle ladere",
    adminChargerOperator: "Operatør",
    adminChargerAddress: "Adresse",
    adminChargerSources: "Kilder",
    adminChargerStatus: "Status",
    adminChargerPower: "Maks. effekt",
    adminChargerUnnamed: "Ladestasjon uten navn",
    adminChargerAccess: "Tilgang",
    adminChargerCost: "Pris",
    adminChargerPoints: "Ladepunkter",
    adminChargerConnectors: "Kontakter",
    adminChargerLocation: "Plassering",
    adminChargerOpenOnMap: "Åpne i EV Maps",
    adminChargerTabs: "Laderens data",
    adminChargerTabPrices: "Priser",
    adminChargerTabReports: "Rapporter",
    adminChargerTabUnavailability: "Utilgjengelighet",
    adminChargerTabAlerts: "Prisvarsler",
  },
  messages: {
    adminChargersNotLoaded: "Laderne kunne ikke lastes inn. Prøv igjen.",
    adminChargersHint: "Finn en lader etter ID, navn, operatør eller adresse.",
    adminChargersFound: "Ladere som passer «{query}»: {count}",
    adminChargersNoMatches: "Ingen ladere passer «{query}».",
    adminChargersNoFilterMatches: "Ingen ladere passer til disse filtrene.",
    adminChargerGone: "Ingen kilde viser denne laderen nå: dataene ligger under ID-en.",
    adminChargerNoPrices: "Kildene til denne laderen har ingen priser.",
  },
};

export { adminChargers };
