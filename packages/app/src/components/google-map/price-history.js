// The charger details' price history (#463): the charger's usual price over
// the last 30 days, how the price now compares, the hours and days it's much
// cheaper or pricier, and its average price by hour of the day. From the
// Worker's hourly history (packages/worker/src/charger-prices.js), for
// signed-in users, as live availability.

import { chosenCurrency, fetchExchangeRates, onCurrencyChange } from "../../lib/currency.js";
import { message } from "../../lib/messages.js";
import { showPriceAlert } from "./price-alert.js";
import {
  convertHistory,
  formatHour,
  formatHourRanges,
  formatPrice,
  percentFromUsual,
  weekdayName,
} from "../../lib/price-history.js";

// Sources the Worker gathers prices of (PRICE_SOURCES in charger-prices.js).
const PRICE_SOURCES = ["eipa"];

const priceHistoryIds = (charger) =>
  (charger.ids ?? [charger.id]).filter((id) => PRICE_SOURCES.includes(id.split(":")[0]));

// The charger's history, or null without one (or signed out).
const fetchPriceHistory = async (ids) => {
  const response = await fetch(`/api/chargers/prices?ids=${ids.map(encodeURIComponent).join(",")}`);
  if (!response.ok) {
    return null;
  }
  return (await response.json()).history ?? null;
};

// The cheap and pricey hours, as chips: an arrow and the hours, with the
// whole sentence for screen readers.
const hourHighlightsOf = (lang, history) =>
  [
    ...history.cheapHours.map((range) => ({ level: "lower", key: "priceCheaperAt", range })),
    ...history.expensiveHours.map((range) => ({ level: "higher", key: "pricePricierAt", range })),
  ].map(({ level, key, range }) => ({
    level,
    hours: formatHourRanges(lang, [range]),
    text: message(key, { hours: formatHourRanges(lang, [range]) }),
  }));

const levelOf = (value, usual) => {
  if (value === null || value === undefined) {
    return "none";
  }
  if (value >= usual * 1.1) {
    return "higher";
  }
  return value <= usual * 0.9 ? "lower" : "usual";
};

const iconOf = (section, level) =>
  section
    .querySelector(`.price-icon-${level === "none" ? "usual" : level}`)
    .content.cloneNode(true);

// The hour of the day now where the charger is, for the chart's marker.
const hourNow = (timeZone) => {
  try {
    return (
      Number(
        new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23", timeZone }).format(
          new Date()
        )
      ) % 24
    );
  } catch {
    return new Date().getHours();
  }
};

const renderNow = (section, lang, history) => {
  const now = section.querySelector(".price-now");
  now.hidden = history.current === null;
  if (history.current === null) {
    return;
  }
  const level = history.currentLevel ?? "usual";
  now.dataset.level = level;
  const price = formatPrice(lang, history.current, history.unit);
  const percent = percentFromUsual(history);
  section.querySelector(".price-now-value").textContent = new Intl.NumberFormat(lang, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(history.current);
  section.querySelector(".price-now-unit").textContent = history.unit;
  section.querySelector(".price-trend-icon").replaceChildren(iconOf(section, level));
  section.querySelector(".price-trend-percent").textContent =
    level === "usual" ? "" : `${percent}%`;
  section.querySelector(".price-now-text").textContent =
    level === "higher"
      ? message("priceNowHigher", { price, percent })
      : level === "lower"
        ? message("priceNowLower", { price, percent })
        : message("priceNowUsual", { price });
};

const renderGauge = (section, lang, history) => {
  const gauge = section.querySelector(".price-gauge");
  const steady = section.querySelector(".price-steady");
  const span = history.max - history.min;
  gauge.hidden = span <= 0;
  steady.hidden = span > 0;
  const usual = message("priceUsual", { price: formatPrice(lang, history.usual, history.unit) });
  if (span <= 0) {
    steady.textContent = `${usual} · ${message("priceSteady")}`;
    return;
  }
  const at = (value) =>
    `${(Math.min(Math.max((value - history.min) / span, 0), 1) * 100).toFixed(1)}%`;
  section.querySelector(".price-gauge-text").textContent = `${usual}. ${message("priceRange", {
    min: formatPrice(lang, history.min, history.unit),
    max: formatPrice(lang, history.max, history.unit),
  })}.`;
  section.querySelector(".price-gauge-usual").style.setProperty("--at", at(history.usual));
  const nowDot = section.querySelector(".price-gauge-now");
  nowDot.hidden = history.current === null;
  if (history.current !== null) {
    nowDot.style.setProperty("--at", at(history.current));
    nowDot.dataset.level = history.currentLevel ?? "usual";
  }
  section.querySelector(".price-gauge-min").textContent = formatPrice(
    lang,
    history.min,
    history.unit
  );
  section.querySelector(".price-gauge-max").textContent = formatPrice(
    lang,
    history.max,
    history.unit
  );
  section.querySelector(".price-gauge-usual-value").textContent = formatPrice(
    lang,
    history.usual,
    history.unit
  );
};

const renderHighlights = (section, lang, history) => {
  const list = section.querySelector(".price-highlights");
  list.replaceChildren(
    ...hourHighlightsOf(lang, history).map(({ level, hours, text }) => {
      const item = document.createElement("li");
      item.className = "price-chip";
      item.dataset.level = level;
      const label = document.createElement("span");
      label.className = "visually-hidden";
      label.textContent = text;
      const visible = document.createElement("span");
      visible.setAttribute("aria-hidden", "true");
      visible.textContent = hours;
      item.append(iconOf(section, level), visible, label);
      return item;
    })
  );
  list.hidden = list.children.length === 0;
};

// A dot per weekday, green where it's much cheaper, red where it's pricier.
const renderWeek = (section, lang, history) => {
  const week = section.querySelector(".price-week");
  const days = history.byWeekday ?? [];
  week.hidden = !days.some((value) => value !== null);
  week.replaceChildren(
    ...days.map((value, day) => {
      const item = document.createElement("li");
      const level = history.cheapDays.includes(day)
        ? "lower"
        : history.expensiveDays.includes(day)
          ? "higher"
          : levelOf(value, history.usual) === "none"
            ? "none"
            : "usual";
      item.className = "price-day";
      item.dataset.level = level;
      const name = weekdayName(lang, day);
      const text =
        value === null ? `${name}: –` : `${name}: ${formatPrice(lang, value, history.unit)}`;
      item.title = text;
      const initial = document.createElement("span");
      initial.setAttribute("aria-hidden", "true");
      initial.textContent = new Intl.DateTimeFormat(lang, {
        weekday: "narrow",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(2026, 10, 2 + day)));
      const label = document.createElement("span");
      label.className = "visually-hidden";
      label.textContent = text;
      item.append(initial, label);
      return item;
    })
  );
};

const renderChart = (section, lang, history) => {
  const chart = section.querySelector(".price-chart");
  const bars = chart.querySelector(".price-bars");
  bars.replaceChildren();
  chart.hidden = !history.byHour;
  if (!history.byHour) {
    return;
  }
  const max = Math.max(...history.byHour.filter((value) => value !== null));
  const now = hourNow(history.timeZone);
  for (const [hour, value] of history.byHour.entries()) {
    const bar = document.createElement("li");
    bar.className = "price-bar";
    bar.dataset.level = levelOf(value, history.usual);
    bar.style.setProperty("--share", value === null || !max ? 0 : value / max);
    const text =
      value === null
        ? `${formatHour(lang, hour)}: –`
        : `${formatHour(lang, hour)}: ${formatPrice(lang, value, history.unit)}`;
    bar.title = text;
    if (hour === now) {
      bar.dataset.now = "";
    }
    const label = document.createElement("span");
    label.className = "visually-hidden";
    label.textContent = text;
    bar.append(label);
    bars.append(bar);
  }
};

// Fills in the section with `history` in the chosen currency (the source's
// own without one, or without the rates to convert).
const renderHistory = async (section, history) => {
  const currency = chosenCurrency();
  const rates = currency ? await fetchExchangeRates() : null;
  const shown = convertHistory(history, currency, rates);
  const lang = document.documentElement.lang || "en";
  renderNow(section, lang, shown);
  renderGauge(section, lang, shown);
  renderHighlights(section, lang, shown);
  renderWeek(section, lang, shown);
  section.querySelector(".price-not-enough").hidden = Boolean(shown.byHour);
  renderChart(section, lang, shown);
};

// The section and history shown, re-rendered when the currency changes.
let shownHistory = null;
onCurrencyChange(() => {
  if (shownHistory && !shownHistory.section.hidden) {
    renderHistory(shownHistory.section, shownHistory.history);
  }
});

// Fills in the section, hidden while there's no history; `isCurrent()` says
// the same charger is still open once the history loads.
const showPriceHistory = async (section, charger, { signedIn, isCurrent }) => {
  section.hidden = true;
  shownHistory = null;
  const ids = priceHistoryIds(charger);
  if (!signedIn || !ids.length) {
    return;
  }
  let history;
  try {
    history = await fetchPriceHistory(ids);
  } catch (error) {
    console.error("Could not load the charger's price history:", error);
    return;
  }
  if (!history || !isCurrent()) {
    return;
  }
  await renderHistory(section, history);
  if (!isCurrent()) {
    return;
  }
  shownHistory = { section, history };
  section.hidden = false;
  showPriceAlert(section, { id: history.id, name: charger.name }, { isCurrent });
};

export { priceHistoryIds, showPriceHistory };
