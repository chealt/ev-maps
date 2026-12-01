// The data of a page rendered on the server: in production the Worker gives
// it to the page; in the tests it's passed in a header (src/lib/page-data.js).
// `props` is { data } or { failed: true }, or a function of the page's URL
// returning one.
const fakePageData = (page, path, props) =>
  page.route(path, (route) => {
    const url = new URL(route.request().url());
    return route.continue({
      headers: {
        ...route.request().headers(),
        "x-ev-maps-page-data": JSON.stringify(typeof props === "function" ? props(url) : props),
      },
    });
  });

// The admin errors page, /{lang}/admin/errors/ with any query.
const ERRORS_PAGE = /\/admin\/errors\/(\?.*)?$/;

// The Chargers admin's search, /{lang}/admin/chargers/ with any query (#534).
const CHARGERS_PAGE = /\/admin\/chargers\/(\?.*)?$/;

// A charger's page in the Chargers admin, /{lang}/admin/chargers/charger/
// with any query (#534).
const CHARGER_PAGE = /\/admin\/chargers\/charger\/(\?.*)?$/;

// The admin unavailable chargers page, /{lang}/admin/chargers/unavailability/.
const UNAVAILABILITY_PAGE = /\/admin\/chargers\/unavailability\/(\?.*)?$/;

// The admin charger reports page, /{lang}/admin/chargers/reports/ with any
// query.
const CHARGER_REPORTS_PAGE = /\/admin\/chargers\/reports\/(\?.*)?$/;

// The admin overview, /{lang}/admin/, with its dashboard.
const OVERVIEW_PAGE = /\/(en|pl|hu|es|de|fr|sk|cs|nb|sv|pt|it|da)\/admin\/(\?.*)?$/;

// The admin charger suggestions page, /{lang}/admin/chargers/suggestions/
// with any query.
const SUGGESTIONS_PAGE = /\/admin\/chargers\/suggestions\/(\?.*)?$/;

// The admin usage page, /{lang}/admin/usage/ with any query.
const USAGE_PAGE = /\/admin\/usage\/(\?.*)?$/;

// The admin test reports page, /{lang}/admin/reports/ with any query (not
// a report's files, under it).
const REPORTS_PAGE = /\/admin\/reports\/(\?.*)?$/;

// The admin Usage section's preference pages, /{lang}/admin/usage/{section}/.
const PREFERENCES_PAGE = /\/admin\/usage\/(settings|filters|routes)\/$/;

// The admin sponsor stats page, /{lang}/admin/sponsors/ with any query.
const SPONSORS_PAGE = /\/admin\/sponsors\/(\?.*)?$/;

// The admin price chart page, /{lang}/admin/chargers/prices/ with any query.
const PRICES_PAGE = /\/admin\/chargers\/prices\/(\?.*)?$/;

// The admin price changes page, /{lang}/admin/chargers/changes/ with any
// query.
const PRICE_CHANGES_PAGE = /\/admin\/chargers\/changes\/(\?.*)?$/;

// The admin price alerts page, /{lang}/admin/chargers/alerts/ (#501).
const PRICE_ALERTS_PAGE = /\/admin\/chargers\/alerts\/(\?.*)?$/;

// The admin performance page, /{lang}/admin/performance/ with any query.
const PERFORMANCE_PAGE = /\/admin\/performance\/(\?.*)?$/;

export {
  CHARGER_PAGE,
  CHARGER_REPORTS_PAGE,
  CHARGERS_PAGE,
  ERRORS_PAGE,
  OVERVIEW_PAGE,
  PREFERENCES_PAGE,
  PERFORMANCE_PAGE,
  PRICE_ALERTS_PAGE,
  PRICE_CHANGES_PAGE,
  PRICES_PAGE,
  REPORTS_PAGE,
  SPONSORS_PAGE,
  SUGGESTIONS_PAGE,
  UNAVAILABILITY_PAGE,
  USAGE_PAGE,
  fakePageData,
};
