// The charger details' cheap price alert (#474): in the price history, a
// toggle to be emailed when the charger's price is close to its lowest of
// the last 30 days. The Worker keeps the alerts and sends them
// (packages/worker/src/price-alerts.js); a user may have 1, or 10 with a
// monthly sponsorship.

import { message } from "../../lib/messages.js";

// The user's alerts and limit, loaded once a page.
let alertsPromise = null;

const loadAlerts = () => {
  alertsPromise ??= fetch("/api/price-alerts")
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  return alertsPromise;
};

// As the Worker's isCheap (price-alerts.js): the price now within 10% of
// the 30 days' range above the lowest; a steady price never is.
const isCheap = ({ current, min, max }) =>
  current !== null && max > min && current <= min + (max - min) * 0.1;

const setPressed = (button, pressed) => button.setAttribute("aria-pressed", String(pressed));

const limitText = (limit) =>
  message(limit > 1 ? "priceAlertSponsorLimit" : "priceAlertLimit", { count: limit });

// Shows the toggle for the charger of `history`.
const showPriceAlert = async (section, history, name, { isCurrent }) => {
  const { id } = history;
  const container = section.querySelector(".price-alert");
  const button = container.querySelector(".price-alert-button");
  const status = container.querySelector(".price-alert-status");
  container.hidden = true;
  status.textContent = "";
  const data = await loadAlerts();
  if (!data || !isCurrent()) {
    return;
  }
  const on = data.alerts.some((alert) => alert.chargerId === id);
  // Already cheap: nothing to be told, unless the alert is on to turn off.
  if (isCheap(history) && !on) {
    return;
  }
  setPressed(button, on);
  // At the limit, another can't be set: say so up front.
  const atLimit = !on && data.alerts.length >= data.limit;
  button.disabled = atLimit;
  if (atLimit) {
    status.textContent = limitText(data.limit);
  }
  button.onclick = async () => {
    const on = button.getAttribute("aria-pressed") !== "true";
    button.disabled = true;
    status.textContent = "";
    try {
      const response = await fetch(`/api/price-alerts/${encodeURIComponent(id)}`, {
        method: on ? "PUT" : "DELETE",
        headers: { "content-type": "application/json" },
        body: on
          ? JSON.stringify({ chargerName: name ?? null, lang: document.documentElement.lang })
          : undefined,
      });
      if (response.status === 409) {
        status.textContent = limitText((await response.json()).limit ?? data.limit);
        button.dataset.atLimit = "";
        return;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      data.alerts = on
        ? [...data.alerts, { chargerId: id, chargerName: name, channel: "email" }]
        : data.alerts.filter((alert) => alert.chargerId !== id);
      setPressed(button, on);
      status.textContent = on ? message("priceAlertOn") : message("priceAlertOff");
    } catch (error) {
      console.error("Could not save the price alert:", error);
      status.textContent = message("priceAlertFailed");
    } finally {
      button.disabled = "atLimit" in button.dataset;
      delete button.dataset.atLimit;
    }
  };
  container.hidden = false;
};

export { showPriceAlert };
