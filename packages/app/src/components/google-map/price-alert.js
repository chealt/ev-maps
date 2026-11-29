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

const setPressed = (button, pressed) => button.setAttribute("aria-pressed", String(pressed));

const limitText = (limit) =>
  message(limit > 1 ? "priceAlertSponsorLimit" : "priceAlertLimit", { count: limit });

// Shows the toggle for the charger whose price history `id` is.
const showPriceAlert = async (section, { id, name }, { isCurrent }) => {
  const container = section.querySelector(".price-alert");
  const button = container.querySelector(".price-alert-button");
  const status = container.querySelector(".price-alert-status");
  container.hidden = true;
  status.textContent = "";
  const data = await loadAlerts();
  if (!data || !isCurrent()) {
    return;
  }
  setPressed(
    button,
    data.alerts.some((alert) => alert.chargerId === id)
  );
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
      button.disabled = false;
    }
  };
  container.hidden = false;
};

export { showPriceAlert };
