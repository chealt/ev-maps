// Formats a charger's price history (packages/worker's charger-prices.js)
// for the charger details: prices with their unit, hours of the day and days
// of the week, in the page's language.
//
// Its rules too, for the panel (price-history.js, the Web Component): which
// of the charger's ids have live prices, a price's level against the usual
// one, and the day and hour now where the charger is. They're unit tested
// here (price-history.test.js), so the panel only has its wiring checked end
// to end (price-history.spec.js).

// A Monday, for the weekdays' names (0 is Monday, as the Worker counts).
const MONDAY = Date.UTC(2026, 10, 2);
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Sources the Worker gathers prices of (PRICE_SOURCES in
// packages/worker/src/charger-prices.js).
const PRICE_SOURCES = ["eipa", "irve"];

// The charger's ids the Worker has live prices of: one merged from another
// source has none.
const priceHistoryIds = (charger) =>
  (charger.ids ?? [charger.id]).filter((id) => PRICE_SOURCES.includes(id.split(":")[0]));

// A price against the usual one: "higher" from 10% above it, "lower" to 10%
// below it, "usual" between; no price at all is "none".
const priceLevel = (value, usual) => {
  if (value === null || value === undefined) {
    return "none";
  }
  if (value >= usual * 1.1) {
    return "higher";
  }
  return value <= usual * 0.9 ? "lower" : "usual";
};

// The day of the week (0 is Monday) now where the charger is, for the chart's
// default day.
const weekdayIn = (timeZone, now = new Date()) => {
  try {
    const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(now);
    const index = WEEKDAYS.indexOf(day);
    if (index !== -1) {
      return index;
    }
  } catch {
    // Fall back to the browser's local time zone below.
  }
  return (now.getDay() + 6) % 7;
};

// The hour of the day now where the charger is, for the chart's marker.
const hourIn = (timeZone, now = new Date()) => {
  try {
    return (
      Number(
        new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone }).format(now)
      ) % 24
    );
  } catch {
    return now.getHours();
  }
};

// 2.49 and "PLN/kWh" -> "2.49 PLN/kWh".
const formatPrice = (lang, value, unit) =>
  `${new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ${unit}`;

const formatHour = (lang, hour) =>
  new Intl.DateTimeFormat(lang, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2026, 0, 1, hour % 24)));

// [{ from: 22, to: 6 }] -> "22:00–06:00".
const formatHourRanges = (lang, ranges) =>
  new Intl.ListFormat(lang, { type: "conjunction" }).format(
    ranges.map(({ from, to }) => `${formatHour(lang, from)}–${formatHour(lang, to)}`)
  );

const weekdayName = (lang, day) =>
  new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(
    new Date(MONDAY + day * 24 * 60 * 60 * 1000)
  );

// [5, 6] -> "Saturday and Sunday".
const formatDays = (lang, days) =>
  new Intl.ListFormat(lang, { type: "conjunction" }).format(
    days.map((day) => weekdayName(lang, day))
  );

// How far the current price is from the usual one, in whole percent.
const percentFromUsual = ({ current, usual }) =>
  usual ? Math.round((Math.abs(current - usual) / usual) * 100) : 0;

// The history's prices in `currency` ({ EUR: 0.92, … } per US dollar), its
// unit e.g. "EUR/kWh"; as it is without a currency, or the rates to convert.
const convertHistory = (history, currency, rates) => {
  const [from, per] = history.unit.split("/");
  const factor =
    currency && rates?.[from] > 0 && rates?.[currency] > 0 ? rates[currency] / rates[from] : null;
  if (!factor || from === currency) {
    return history;
  }
  const value = (price) => (price === null || price === undefined ? price : price * factor);
  return {
    ...history,
    unit: per ? `${currency}/${per}` : currency,
    current: value(history.current),
    usual: value(history.usual),
    min: value(history.min),
    max: value(history.max),
    byHour: history.byHour?.map(value) ?? history.byHour,
    byWeekday: history.byWeekday?.map(value) ?? history.byWeekday,
    byWeekdayHour:
      history.byWeekdayHour?.map((hours) => hours?.map(value) ?? hours) ?? history.byWeekdayHour,
  };
};

export {
  convertHistory,
  formatDays,
  formatHour,
  formatHourRanges,
  formatPrice,
  hourIn,
  percentFromUsual,
  priceHistoryIds,
  priceLevel,
  weekdayIn,
  weekdayName,
};
