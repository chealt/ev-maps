// The rules behind the charger details' cheap price alert (price-alert.js):
// whether the price now is worth being told about, whether another alert can
// be set, and which channel it starts on. Pure, so they're unit tested here
// (price-alert-state.test.js) and the panel is checked end to end
// (price-history.spec.js).

// As the notifications Worker's isCheap
// (packages/notifications-worker/src/price-alerts.js): the price now within
// 10% of the 30 days' range above the lowest; a steady price never is.
const isCheap = ({ current, min, max }) =>
  current !== null && max > min && current <= min + (max - min) * 0.1;

// At the limit, another alert can't be set; one that's on can still be
// turned off. A null limit is no limit (a chealt.com user's).
const isAtLimit = ({ limit, alerts, on }) => !on && limit !== null && alerts.length >= limit;

// The channel it starts on: the alert's own, or the one chosen last on this
// device when the Worker offers it, or email.
const chosenChannel = ({ alertChannel, saved, offered }) =>
  alertChannel ?? (offered[saved] ? saved : "email");

export { chosenChannel, isAtLimit, isCheap };
