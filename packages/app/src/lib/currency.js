// The currency prices are shown in (#466): each source's own by default
// (e.g. EIPA's PLN), unless the user chose one in the account menu. Prices
// are converted with the Worker's daily exchange rates
// (packages/worker/src/exchange-rates.js).

import { createAccountPreference } from "./account-preference.js";

const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "PLN", "HUF", "CZK", "RON", "SEK", "NOK", "DKK"];

const preference = createAccountPreference({
  storageKey: "ev-maps:currency",
  section: "currency",
  field: "code",
  values: CURRENCIES,
});

// The choice: a currency code, or null for each source's own.
const chosenCurrency = preference.get;
const setCurrency = preference.set;
// Calls `listener(code)` when the choice changes.
const onCurrencyChange = preference.onChange;

let ratesRequest = null;

// { EUR: 0.92, … } per US dollar, or null without them (signed out,
// offline, or none stored yet). Fetched once per page.
const fetchExchangeRates = () => {
  ratesRequest ??= fetch("/api/exchange-rates")
    .then(async (response) => (response.ok ? (await response.json()).rates : null))
    .catch(() => null)
    .then((rates) => {
      if (!rates) {
        ratesRequest = null;
      }
      return rates;
    });
  return ratesRequest;
};

// `amount` of `from` in `to`, or null without both rates.
const convert = (amount, from, to, rates) => {
  if (from === to) {
    return amount;
  }
  const fromRate = rates?.[from];
  const toRate = rates?.[to];
  return fromRate > 0 && toRate > 0 ? (amount / fromRate) * toRate : null;
};

export { CURRENCIES, chosenCurrency, convert, fetchExchangeRates, onCurrencyChange, setCurrency };
