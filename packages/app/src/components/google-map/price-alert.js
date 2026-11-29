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

const limitText = (limit) =>
  message(limit > 1 ? "priceAlertSponsorLimit" : "priceAlertLimit", { count: limit });

// Shows the toggle for the charger of `history`.
const showPriceAlert = async (section, history, name, { isCurrent }) => {
  const { id } = history;
  const container = section.querySelector(".price-alert");
  const toggle = container.querySelector(".price-alert-switch");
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
  toggle.checked = on;
  // At the limit, another can't be set: say so up front.
  const atLimit = !on && data.alerts.length >= data.limit;
  toggle.disabled = atLimit;
  if (atLimit) {
    status.textContent = limitText(data.limit);
  }
  toggle.onchange = async () => {
    const on = toggle.checked;
    toggle.disabled = true;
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
        toggle.checked = false;
        toggle.dataset.atLimit = "";
        return;
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      data.alerts = on
        ? [...data.alerts, { chargerId: id, chargerName: name, channel: "email" }]
        : data.alerts.filter((alert) => alert.chargerId !== id);
    } catch (error) {
      console.error("Could not save the price alert:", error);
      toggle.checked = !on;
      status.textContent = message("priceAlertFailed");
    } finally {
      toggle.disabled = "atLimit" in toggle.dataset;
      delete toggle.dataset.atLimit;
    }
  };
  container.hidden = false;
};

export { showPriceAlert };
