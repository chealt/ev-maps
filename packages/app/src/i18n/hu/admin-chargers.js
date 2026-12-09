// Hungarian: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Töltők",
    adminChargersSearch: "Keresés",
    adminChargersSearchLabel: "Töltő azonosítója, neve, üzemeltetője vagy címe",
    adminChargersSearchButton: "Keresés",
    adminChargersPrices: "Árak",
    adminChargersChanges: "Árváltozások",
    adminChargersBack: "Minden töltő",
    adminChargerOperator: "Üzemeltető",
    adminChargerAddress: "Cím",
    adminChargerSources: "Források",
    adminChargerStatus: "Állapot",
    adminChargerPower: "Max. teljesítmény",
    adminChargerUnnamed: "Név nélküli töltő",
    adminChargerAccess: "Hozzáférés",
    adminChargerCost: "Ár",
    adminChargerPoints: "Töltőpontok",
    adminChargerConnectors: "Csatlakozók",
    adminChargerLocation: "Hely",
    adminChargerOpenOnMap: "Megnyitás az EV Maps-ben",
    adminChargerTabs: "A töltő adatai",
    adminChargerTabPrices: "Árak",
    adminChargerTabReports: "Bejelentések",
    adminChargerTabUnavailability: "Elérhetetlenség",
    adminChargerTabAlerts: "Árriasztások",
  },
  messages: {
    adminChargersNotLoaded: "A töltőket nem sikerült betölteni. Próbáld újra.",
    adminChargersHint: "Keress töltőt azonosító, név, üzemeltető vagy cím alapján.",
    adminChargersFound: "„{query}” találatai: {count}",
    adminChargersNoMatches: "Nincs „{query}” keresésnek megfelelő töltő.",
    adminChargersNoFilterMatches: "Nincs ezeknek a szűrőknek megfelelő töltő.",
    adminChargerGone:
      "Most egyik forrás sem listázza ezt a töltőt: az adatai az azonosítója alatt vannak.",
    adminChargerNoPrices: "A töltő forrásainak nincsenek árai.",
  },
};

export { adminChargers };
