// German: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Ladestationen",
    adminChargersSearch: "Suche",
    adminChargersSearchLabel: "ID, Name, Betreiber oder Adresse der Ladestation",
    adminChargersSearchButton: "Suchen",
    adminChargersPrices: "Preise",
    adminChargersChanges: "Preisänderungen",
    adminChargersBack: "Alle Ladestationen",
    adminChargerOperator: "Betreiber",
    adminChargerAddress: "Adresse",
    adminChargerSources: "Quellen",
    adminChargerStatus: "Status",
    adminChargerPower: "Max. Leistung",
    adminChargerUnnamed: "Ladestation ohne Namen",
    adminChargerAccess: "Zugang",
    adminChargerCost: "Preis",
    adminChargerPoints: "Ladepunkte",
    adminChargerConnectors: "Anschlüsse",
    adminChargerLocation: "Standort",
    adminChargerOpenOnMap: "In EV Maps öffnen",
    adminChargerTabs: "Die Daten der Ladestation",
    adminChargerTabPrices: "Preise",
    adminChargerTabReports: "Meldungen",
    adminChargerTabUnavailability: "Nicht verfügbar",
    adminChargerTabAlerts: "Preisalarme",
  },
  messages: {
    adminChargersNotLoaded: "Die Ladestationen konnten nicht geladen werden. Versuche es erneut.",
    adminChargersHint:
      "Finde eine Ladestation über ihre ID, ihren Namen, Betreiber oder ihre Adresse.",
    adminChargersFound: "Ladestationen zu „{query}“: {count}",
    adminChargersNoMatches: "Keine Ladestation passt zu „{query}“.",
    adminChargersNoFilterMatches: "Keine Ladestation passt zu diesen Filtern.",
    adminChargerGone:
      "Keine Quelle führt diese Ladestation mehr: Ihre Daten stehen unter ihrer ID.",
    adminChargerNoPrices: "Die Quellen dieser Ladestation haben keine Preise.",
  },
};

export { adminChargers };
