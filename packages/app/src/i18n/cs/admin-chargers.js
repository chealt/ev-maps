// Czech: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Nabíječky",
    adminChargersSearch: "Hledat",
    adminChargersSearchLabel: "ID, název, provozovatel nebo adresa nabíječky",
    adminChargersSearchButton: "Hledat",
    adminChargersPrices: "Ceny",
    adminChargersChanges: "Změny cen",
    adminChargersBack: "Všechny nabíječky",
    adminChargerOperator: "Provozovatel",
    adminChargerAddress: "Adresa",
    adminChargerSources: "Zdroje",
    adminChargerStatus: "Stav",
    adminChargerPower: "Max. výkon",
    adminChargerUnnamed: "Nabíječka bez názvu",
    adminChargerAccess: "Přístup",
    adminChargerCost: "Cena",
    adminChargerPoints: "Nabíjecí body",
    adminChargerConnectors: "Konektory",
    adminChargerLocation: "Poloha",
    adminChargerOpenOnMap: "Otevřít v EV Maps",
    adminChargerTabs: "Údaje nabíječky",
    adminChargerTabPrices: "Ceny",
    adminChargerTabReports: "Hlášení",
    adminChargerTabUnavailability: "Nedostupnost",
    adminChargerTabAlerts: "Cenová upozornění",
  },
  messages: {
    adminChargersNotLoaded: "Nabíječky se nepodařilo načíst. Zkuste to znovu.",
    adminChargersHint: "Najděte nabíječku podle ID, názvu, provozovatele nebo adresy.",
    adminChargersFound: "Nabíječky odpovídající „{query}“: {count}",
    adminChargersNoMatches: "Žádná nabíječka neodpovídá „{query}“.",
    adminChargersNoFilterMatches: "Těmto filtrům neodpovídá žádná nabíječka.",
    adminChargerGone: "Žádný zdroj teď tuto nabíječku neuvádí: její údaje jsou pod jejím ID.",
    adminChargerNoPrices: "Zdroje této nabíječky nemají ceny.",
  },
};

export { adminChargers };
