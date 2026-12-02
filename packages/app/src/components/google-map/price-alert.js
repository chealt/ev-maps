// The charger details' cheap price alert (#474): in the price history, a
// toggle to be told when the charger's price is close to its lowest of the
// last 30 days, by email or, where the browser can and the Worker has VAPID
// keys, by Web Push (#479). The Worker keeps the alerts and sends them
// (packages/worker/src/price-alerts.js); a user may have 1, or 10 with a
// monthly sponsorship, and a chealt.com user has no limit (`limit: null`).
//
// Push subscribes the service worker's registration (public/sw.js, which
// shows the notifications) and sends the subscription to the Worker
// (packages/worker/src/web-push.js). The channel chosen last is kept on the device for the next alert.

import { message } from "../../lib/messages.js";

const CHANNEL_KEY = "ev-maps:price-alert-channel";
const SUBSCRIPTIONS_URL = "/api/push-subscriptions";
const CHANNELS = ["email", "push"];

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

const canPush = (data) =>
  Boolean(data.pushKey) &&
  "PushManager" in window &&
  "Notification" in window &&
  Boolean(navigator.serviceWorker);

const savedChannel = () => {
  try {
    const channel = localStorage.getItem(CHANNEL_KEY);
    return CHANNELS.includes(channel) ? channel : "email";
  } catch {
    return "email";
  }
};

const saveChannel = (channel) => {
  try {
    localStorage.setItem(CHANNEL_KEY, channel);
  } catch {
    // Not kept: email next time.
  }
};

class PushBlocked extends Error {}

const keyBytes = (key) =>
  Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

// Asks for notifications and subscribes this device, then tells the Worker.
const subscribePush = async (pushKey) => {
  if ((await Notification.requestPermission()) !== "granted") {
    throw new PushBlocked();
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(pushKey),
    }));
  const response = await fetch(SUBSCRIPTIONS_URL, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
};

// Shows the toggle for the charger of `history`.
const showPriceAlert = async (section, history, name, { isCurrent }) => {
  const { id } = history;
  const container = section.querySelector(".price-alert");
  const toggle = container.querySelector(".price-alert-switch");
  const channels = container.querySelector(".price-alert-channel");
  const status = container.querySelector(".price-alert-status");
  container.hidden = true;
  status.textContent = "";
  const data = await loadAlerts();
  if (!data || !isCurrent()) {
    return;
  }
  const alertOf = () => data.alerts.find((alert) => alert.chargerId === id);
  const on = Boolean(alertOf());
  // Already cheap: nothing to be told, unless the alert is on to turn off.
  if (isCheap(history) && !on) {
    return;
  }
  toggle.checked = on;
  // At the limit, another can't be set: say so up front. A null limit is
  // unlimited.
  const atLimit = !on && data.limit !== null && data.alerts.length >= data.limit;
  toggle.disabled = atLimit;
  if (atLimit) {
    status.textContent = limitText(data.limit);
  }
  const offered = { email: true, push: canPush(data) };
  channels.hidden = !offered.push;
  const radio = (channel) => channels.querySelector(`input[value="${channel}"]`);
  for (const option of CHANNELS) {
    radio(option).closest(".segment").hidden = !offered[option];
  }
  const checkedChannel = () => channels.querySelector("input:checked")?.value ?? "email";
  const saved = savedChannel();
  let channel = alertOf()?.channel ?? (offered[saved] ? saved : "email");
  radio(channel).checked = true;
  const setDisabled = (disabled) => {
    toggle.disabled = disabled;
    for (const input of container.querySelectorAll("input, button")) {
      if (input !== toggle) {
        input.disabled = disabled;
      }
    }
  };
  setDisabled(atLimit);

  // Sets the alert on `chosen` (subscribing first for push), or removes it.
  const save = async (turnOn, chosen) => {
    if (turnOn && chosen === "push") {
      await subscribePush(data.pushKey);
    }
    const response = await fetch(`/api/price-alerts/${encodeURIComponent(id)}`, {
      method: turnOn ? "PUT" : "DELETE",
      headers: { "content-type": "application/json" },
      body: turnOn
        ? JSON.stringify({
            chargerName: name ?? null,
            lang: document.documentElement.lang,
            channel: chosen,
          })
        : undefined,
    });
    if (response.status === 409) {
      return (await response.json()).limit ?? data.limit;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    data.alerts = data.alerts.filter((alert) => alert.chargerId !== id);
    if (turnOn) {
      data.alerts.push({ chargerId: id, chargerName: name, channel: chosen });
    }
    return null;
  };

  // Runs a change; on failure, says why and puts the controls back.
  const change = async (turnOn, chosen) => {
    setDisabled(true);
    status.textContent = "";
    let limited = false;
    try {
      const limit = await save(turnOn, chosen);
      if (limit !== null) {
        status.textContent = limitText(limit);
        limited = true;
      } else {
        channel = chosen;
      }
    } catch (error) {
      if (!(error instanceof PushBlocked)) {
        console.error("Could not save the price alert:", error);
      }
      status.textContent = message(
        error instanceof PushBlocked ? "priceAlertPushBlocked" : "priceAlertFailed"
      );
    } finally {
      toggle.checked = Boolean(alertOf());
      radio(channel).checked = true;
      setDisabled(limited);
    }
  };

  toggle.onchange = () => change(toggle.checked, checkedChannel());
  channels.onchange = () => {
    const chosen = checkedChannel();
    saveChannel(chosen);
    if (toggle.checked) {
      change(true, chosen);
    } else {
      channel = chosen;
    }
  };
  container.hidden = false;
};

export { showPriceAlert };
