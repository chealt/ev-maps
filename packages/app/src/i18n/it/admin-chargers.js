// Italian: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Colonnine",
    adminChargersSearch: "Ricerca",
    adminChargersSearchLabel: "ID, nome, operatore o indirizzo della colonnina",
    adminChargersSearchButton: "Cerca",
    adminChargersPrices: "Prezzi",
    adminChargersChanges: "Variazioni di prezzo",
    adminChargersBack: "Tutte le colonnine",
    adminChargerOperator: "Operatore",
    adminChargerAddress: "Indirizzo",
    adminChargerSources: "Fonti",
    adminChargerStatus: "Stato",
    adminChargerPower: "Potenza max",
    adminChargerUnnamed: "Colonnina senza nome",
    adminChargerAccess: "Accesso",
    adminChargerCost: "Prezzo",
    adminChargerPoints: "Punti di ricarica",
    adminChargerConnectors: "Connettori",
    adminChargerLocation: "Posizione",
    adminChargerOpenOnMap: "Apri su EV Maps",
    adminChargerTabs: "I dati della colonnina",
    adminChargerTabPrices: "Prezzi",
    adminChargerTabReports: "Segnalazioni",
    adminChargerTabUnavailability: "Non disponibilità",
    adminChargerTabAlerts: "Avvisi di prezzo",
  },
  messages: {
    adminChargersNotLoaded: "Impossibile caricare le colonnine. Riprova.",
    adminChargersHint: "Trova una colonnina per ID, nome, operatore o indirizzo.",
    adminChargersFound: "Colonnine per «{query}»: {count}",
    adminChargersNoMatches: "Nessuna colonnina corrisponde a «{query}».",
    adminChargersNoFilterMatches: "Nessuna colonnina corrisponde a questi filtri.",
    adminChargerGone:
      "Nessuna fonte elenca ora questa colonnina: i suoi dati sono sotto il suo ID.",
    adminChargerNoPrices: "Le fonti di questa colonnina non hanno prezzi.",
  },
};

export { adminChargers };
