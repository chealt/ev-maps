// Polish: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Ładowarki",
    adminChargersSearch: "Szukaj",
    adminChargersSearchLabel: "ID, nazwa, operator lub adres ładowarki",
    adminChargersSearchButton: "Szukaj",
    adminChargersPrices: "Ceny",
    adminChargersChanges: "Zmiany cen",
    adminChargersBack: "Wszystkie ładowarki",
    adminChargerOperator: "Operator",
    adminChargerAddress: "Adres",
    adminChargerSources: "Źródła",
    adminChargerStatus: "Stan",
    adminChargerPower: "Maks. moc",
    adminChargerUnnamed: "Ładowarka bez nazwy",
    adminChargerAccess: "Dostęp",
    adminChargerCost: "Cena",
    adminChargerPoints: "Punkty ładowania",
    adminChargerConnectors: "Złącza",
    adminChargerLocation: "Położenie",
    adminChargerOpenOnMap: "Otwórz w EV Maps",
    adminChargerTabs: "Dane ładowarki",
    adminChargerTabPrices: "Ceny",
    adminChargerTabReports: "Zgłoszenia",
    adminChargerTabUnavailability: "Niedostępność",
    adminChargerTabAlerts: "Alerty cenowe",
  },
  messages: {
    adminChargersNotLoaded: "Nie udało się wczytać ładowarek. Spróbuj ponownie.",
    adminChargersHint: "Znajdź ładowarkę po ID, nazwie, operatorze lub adresie.",
    adminChargersFound: "Ładowarki pasujące do „{query}”: {count}",
    adminChargersNoMatches: "Żadna ładowarka nie pasuje do „{query}”.",
    adminChargersNoFilterMatches: "Żadna ładowarka nie pasuje do tych filtrów.",
    adminChargerGone: "Żadne źródło nie podaje teraz tej ładowarki: jej dane są pod jej ID.",
    adminChargerNoPrices: "Źródła tej ładowarki nie mają cen.",
  },
};

export { adminChargers };
