-- Exchange rates (#466), from Open Exchange Rates, refreshed daily
-- (src/exchange-rates.js): how many of a currency one US dollar buys, so the
-- app can show prices in the user's currency.
CREATE TABLE exchange_rates (
  currency_code TEXT PRIMARY KEY,
  rate REAL NOT NULL,
  updated_at INTEGER NOT NULL
);
