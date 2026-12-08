// Cheap price alert notifications (#474, #558): runs hourly in the
// ev-maps-notifications Worker, after the ev-maps Worker gathers prices, and sends
// email (src/email.js) or Web Push (src/web-push.js) alerts for chargers
// whose price is close to their lowest of the last 30 days.

import { isMonthlySponsor } from "@ev-maps/worker/sponsor-status";
import { priceHistory } from "@ev-maps/worker/charger-prices";
import { recordWorkerError } from "@ev-maps/admin/errors.js";
import { sendPriceAlertEmail } from "./email.js";
import { sendPriceAlertPush } from "./web-push.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const FREE_LIMIT = 1;
const MONTHLY_SPONSOR_LIMIT = 10;
// "Close to the lowest": within this share of the 30 days' range above it.
const CLOSE_TO_MIN = 0.1;
const SITE_URL = "https://ev.chealt.com";

const isUnlimited = (env, email) => {
  const domain = env.ADMIN_EMAIL_DOMAIN?.toLowerCase();
  return Boolean(domain) && email?.toLowerCase().endsWith(`@${domain}`);
};

const limitOf = async (env, userId, now, email) => {
  if (isUnlimited(env, email)) {
    return null;
  }
  return (await isMonthlySponsor(env, userId, now)) ? MONTHLY_SPONSOR_LIMIT : FREE_LIMIT;
};

// Whether the history's price now is close to its lowest: a steady price
// never is.
const isCheap = (history) =>
  history !== null &&
  history.current !== null &&
  history.max > history.min &&
  history.current <= history.min + (history.max - history.min) * CLOSE_TO_MIN;

const formatPrice = (lang, value, unit) =>
  `${new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} ${unit}`;

const startOfDay = (time) => Math.floor(time / DAY_MS) * DAY_MS;

const latestPriceHour = async (db) => {
  const row = await db.prepare("SELECT MAX(recorded_at) AS hour FROM charger_price_runs").first();
  return row?.hour ?? null;
};

const SENDERS = {
  email: sendPriceAlertEmail,
  push: sendPriceAlertPush,
};

// Sends the alerts of chargers that are cheap at `hour` (by default the
// latest gathered price hour): each at most once a UTC day, and each user
// at most their limit a day. Returns how many were sent. A push alert none
// of the user's devices got isn't counted, and is tried again the next hour.
const notifyCheapPrices = async (env, hour = null, senders = SENDERS) => {
  const targetHour = hour ?? (await latestPriceHour(env.DB));
  if (targetHour === null) {
    return 0;
  }
  const today = startOfDay(targetHour);
  const { results: alerts } = await env.DB.prepare(
    `SELECT a.user_id, a.charger_id, a.channel, a.charger_name, a.lang, u.email
     FROM price_alerts a JOIN "user" u ON u.id = a.user_id
     WHERE u.emailVerified = 1
       AND (a.notified_at IS NULL OR a.notified_at < ?)
     ORDER BY a.created_at`
  )
    .bind(today)
    .all();
  const histories = new Map();
  const sentToday = new Map();
  let sent = 0;
  for (const alert of alerts) {
    try {
      if (!histories.has(alert.charger_id)) {
        histories.set(alert.charger_id, await priceHistory(env.DB, alert.charger_id, targetHour));
      }
      const history = histories.get(alert.charger_id);
      if (!isCheap(history)) {
        continue;
      }
      if (!sentToday.has(alert.user_id)) {
        const [limit, { count }] = await Promise.all([
          limitOf(env, alert.user_id, targetHour, alert.email),
          env.DB.prepare(
            "SELECT COUNT(*) AS count FROM price_alerts WHERE user_id = ? AND notified_at >= ?"
          )
            .bind(alert.user_id, today)
            .first(),
        ]);
        sentToday.set(alert.user_id, { limit, count });
      }
      const quota = sentToday.get(alert.user_id);
      if (quota.limit !== null && quota.count >= quota.limit) {
        continue;
      }
      const send = senders[alert.channel];
      if (!send) {
        continue;
      }
      const delivered = await send(env, {
        email: alert.email,
        userId: alert.user_id,
        lang: alert.lang,
        charger: alert.charger_name || alert.charger_id,
        price: formatPrice(alert.lang, history.current, history.unit),
        min: formatPrice(alert.lang, history.min, history.unit),
        url: `${env.BETTER_AUTH_URL || SITE_URL}/${alert.lang}/`,
      });
      if (delivered === false) {
        continue;
      }
      await env.DB.prepare(
        "UPDATE price_alerts SET notified_at = ? WHERE user_id = ? AND charger_id = ? AND channel = ?"
      )
        .bind(targetHour, alert.user_id, alert.charger_id, alert.channel)
        .run();
      quota.count++;
      sent++;
    } catch (error) {
      console.error("Price alert failed:", error.message);
      await recordWorkerError(env, error, { context: "price alert" });
    }
  }
  console.log(`Price alerts: ${sent} sent`);
  return sent;
};

export { isCheap, latestPriceHour, notifyCheapPrices };
