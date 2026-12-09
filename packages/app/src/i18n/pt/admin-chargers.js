// Portuguese: the admin area's Chargers section (#534). See ../index.js for
// how the sections are put together and which pages get which.

const adminChargers = {
  page: {
    adminChargers: "Carregadores",
    adminChargersSearch: "Pesquisa",
    adminChargersSearchLabel: "ID, nome, operador ou morada do carregador",
    adminChargersSearchButton: "Pesquisar",
    adminChargersPrices: "Preços",
    adminChargersChanges: "Alterações de preço",
    adminChargersBack: "Todos os carregadores",
    adminChargerOperator: "Operador",
    adminChargerAddress: "Morada",
    adminChargerSources: "Fontes",
    adminChargerStatus: "Estado",
    adminChargerPower: "Potência máx.",
    adminChargerUnnamed: "Carregador sem nome",
    adminChargerAccess: "Acesso",
    adminChargerCost: "Preço",
    adminChargerPoints: "Pontos de carregamento",
    adminChargerConnectors: "Conectores",
    adminChargerLocation: "Localização",
    adminChargerOpenOnMap: "Abrir no EV Maps",
    adminChargerTabs: "Os dados do carregador",
    adminChargerTabPrices: "Preços",
    adminChargerTabReports: "Relatos",
    adminChargerTabUnavailability: "Indisponibilidade",
    adminChargerTabAlerts: "Alertas de preço",
  },
  messages: {
    adminChargersNotLoaded: "Não foi possível carregar os carregadores. Tente novamente.",
    adminChargersHint: "Encontre um carregador pelo ID, nome, operador ou morada.",
    adminChargersFound: "Carregadores correspondentes a “{query}”: {count}",
    adminChargersNoMatches: "Nenhum carregador corresponde a “{query}”.",
    adminChargersNoFilterMatches: "Nenhum carregador corresponde a estes filtros.",
    adminChargerGone: "Nenhuma fonte lista agora este carregador: os seus dados estão no seu ID.",
    adminChargerNoPrices: "As fontes deste carregador não têm preços.",
  },
};

export { adminChargers };
