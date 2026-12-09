// Spanish: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Cargadores",
    adminChargersSearch: "Buscar",
    adminChargersSearchLabel: "ID, nombre, operador o dirección del cargador",
    adminChargersSearchButton: "Buscar",
    adminChargersPrices: "Precios",
    adminChargersChanges: "Cambios de precio",
    adminChargersBack: "Todos los cargadores",
    adminChargerOperator: "Operador",
    adminChargerAddress: "Dirección",
    adminChargerSources: "Fuentes",
    adminChargerStatus: "Estado",
    adminChargerPower: "Potencia máx.",
    adminChargerUnnamed: "Cargador sin nombre",
    adminChargerAccess: "Acceso",
    adminChargerCost: "Precio",
    adminChargerPoints: "Puntos de carga",
    adminChargerConnectors: "Conectores",
    adminChargerLocation: "Ubicación",
    adminChargerOpenOnMap: "Abrir en EV Maps",
    adminChargerTabs: "Los datos del cargador",
    adminChargerTabPrices: "Precios",
    adminChargerTabReports: "Informes",
    adminChargerTabUnavailability: "No disponibilidad",
    adminChargerTabAlerts: "Alertas de precio",
  },
  messages: {
    adminChargersNotLoaded: "No se pudieron cargar los cargadores. Inténtalo de nuevo.",
    adminChargersHint: "Busca un cargador por su ID, nombre, operador o dirección.",
    adminChargersFound: "Cargadores que coinciden con «{query}»: {count}",
    adminChargersNoMatches: "Ningún cargador coincide con «{query}».",
    adminChargersNoFilterMatches: "Ningún cargador coincide con estos filtros.",
    adminChargerGone: "Ninguna fuente lista ahora este cargador: sus datos están bajo su ID.",
    adminChargerNoPrices: "Las fuentes de este cargador no tienen precios.",
  },
};

export { adminChargers };
