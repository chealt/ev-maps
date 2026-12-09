// Swedish: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Laddare",
    adminChargersSearch: "Sök",
    adminChargersSearchLabel: "Laddarens ID, namn, operatör eller adress",
    adminChargersSearchButton: "Sök",
    adminChargersPrices: "Priser",
    adminChargersChanges: "Prisändringar",
    adminChargersBack: "Alla laddare",
    adminChargerOperator: "Operatör",
    adminChargerAddress: "Adress",
    adminChargerSources: "Källor",
    adminChargerStatus: "Status",
    adminChargerPower: "Max. effekt",
    adminChargerUnnamed: "Laddare utan namn",
    adminChargerAccess: "Åtkomst",
    adminChargerCost: "Pris",
    adminChargerPoints: "Laddpunkter",
    adminChargerConnectors: "Kontakter",
    adminChargerLocation: "Plats",
    adminChargerOpenOnMap: "Öppna i EV Maps",
    adminChargerTabs: "Laddarens data",
    adminChargerTabPrices: "Priser",
    adminChargerTabReports: "Rapporter",
    adminChargerTabUnavailability: "Otillgänglighet",
    adminChargerTabAlerts: "Prisaviseringar",
  },
  messages: {
    adminChargersNotLoaded: "Laddarna kunde inte läsas in. Försök igen.",
    adminChargersHint: "Hitta en laddare efter ID, namn, operatör eller adress.",
    adminChargersFound: "Laddare som matchar ”{query}”: {count}",
    adminChargersNoMatches: "Inga laddare matchar ”{query}”.",
    adminChargersNoFilterMatches: "Inga laddare matchar de här filtren.",
    adminChargerGone: "Ingen källa listar laddaren nu: dess data finns under dess ID.",
    adminChargerNoPrices: "Laddarens källor har inga priser.",
  },
};

export { adminChargers };
