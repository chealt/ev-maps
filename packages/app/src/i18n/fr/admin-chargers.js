// French: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Bornes",
    adminChargersSearch: "Recherche",
    adminChargersSearchLabel: "ID, nom, opérateur ou adresse de la borne",
    adminChargersSearchButton: "Rechercher",
    adminChargersPrices: "Prix",
    adminChargersChanges: "Changements de prix",
    adminChargersBack: "Toutes les bornes",
    adminChargerOperator: "Opérateur",
    adminChargerAddress: "Adresse",
    adminChargerSources: "Sources",
    adminChargerStatus: "État",
    adminChargerPower: "Puissance max.",
    adminChargerUnnamed: "Borne sans nom",
    adminChargerAccess: "Accès",
    adminChargerCost: "Prix",
    adminChargerPoints: "Points de charge",
    adminChargerConnectors: "Connecteurs",
    adminChargerLocation: "Emplacement",
    adminChargerOpenOnMap: "Ouvrir dans EV Maps",
    adminChargerTabs: "Les données de la borne",
    adminChargerTabPrices: "Prix",
    adminChargerTabReports: "Signalements",
    adminChargerTabUnavailability: "Indisponibilité",
    adminChargerTabAlerts: "Alertes de prix",
  },
  messages: {
    adminChargersNotLoaded: "Les bornes n’ont pas pu être chargées. Réessayez.",
    adminChargersHint: "Trouvez une borne par son ID, son nom, son opérateur ou son adresse.",
    adminChargersFound: "Bornes correspondant à « {query} » : {count}",
    adminChargersNoMatches: "Aucune borne ne correspond à « {query} ».",
    adminChargersNoFilterMatches: "Aucune borne ne correspond à ces filtres.",
    adminChargerGone: "Aucune source ne liste plus cette borne : ses données sont sous son ID.",
    adminChargerNoPrices: "Les sources de cette borne n’ont pas de prix.",
  },
};

export { adminChargers };
