// Cheap price alerts (#474): a signed-in user asks, in a charger's details,
// to be told when its price is close to its own lowest of the last 30 days.
// By email (#478) or Web Push (#479, src/web-push.js).
//
// - GET /api/price-alerts: { alerts: [{ chargerId, chargerName, channel,
//   createdAt }], limit, pushKey } (signed in); pushKey is the VAPID public
//   key to subscribe with, or null without push
// - PUT /api/price-alerts/{id}: sets one, with { chargerName, lang, channel
//   ("email" by default, or "push") }, replacing the charger's alert on
//   another channel; 409 at the limit
// - DELETE /api/price-alerts/{id}: removes the charger's alert; with no push
//   alerts left, the user's push subscriptions go too
//
// The limit is both how many alerts a user may have and how many
// notifications they get a day: 1, or MONTHLY_SPONSOR_LIMIT with an active
// monthly sponsorship (src/sponsor-status.js). A user whose email is at
// ADMIN_EMAIL_DOMAIN (chealt.com) has no limit: the API answers `limit: null`
// and each alert still notifies at most once a UTC day. Alerts are checked
// hourly by the ev-maps-notifications Worker's cron
// (packages/notifications-worker/src/price-alerts.js).

import { PRICE_SOURCES } from "./charger-prices.js";
import { withMergedNames } from "./merged-chargers.js";
import { isMonthlySponsor } from "./sponsor-status.js";
import { canPush } from "./web-push.js";

const ALERTS_PATH = "/api/price-alerts";
const ALERT_PATH = /^\/api\/price-alerts\/([^/]+)$/;
const ID_PATTERN = /^[a-z]+:[\w.:-]{1,120}$/i;
const MAX_BODY_BYTES = 2 * 1024;
const LANG_PATTERN = /^[a-z]{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const FREE_LIMIT = 1;
const MONTHLY_SPONSOR_LIMIT = 10;
const CHANNELS = ["email", "push"];

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// Whether `email` is at the admin area's domain, whose users have no limit.
const isUnlimited = (env, email) => {
  const domain = env.ADMIN_EMAIL_DOMAIN?.toLowerCase();
  return Boolean(domain) && email?.toLowerCase().endsWith(`@${domain}`);
};

// How many alerts a user may have and get a day, or null when unlimited.
const limitOf = async (env, userId, now = Date.now(), email = null) => {
  if (email === null) {
    const row = await env.DB.prepare('SELECT email FROM "user" WHERE id = ?').bind(userId).first();
    email = row?.email ?? null;
  }
  if (isUnlimited(env, email)) {
    return null;
  }
  return (await isMonthlySponsor(env, userId, now)) ? MONTHLY_SPONSOR_LIMIT : FREE_LIMIT;
};

const listAlerts = async (db, userId) => {
  const { results } = await db
    .prepare(
      `SELECT charger_id, charger_name, channel, created_at FROM price_alerts
       WHERE user_id = ? ORDER BY created_at DESC`
    )
    .bind(userId)
    .all();
  return results.map((row) => ({
    chargerId: row.charger_id,
    chargerName: row.charger_name,
    channel: row.channel,
    createdAt: row.created_at,
  }));
};

const saveAlert = async (request, env, userId, id, now) => {
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return json({ error: "Too large" }, 413);
  }
  let alert;
  try {
    alert = JSON.parse(body || "{}");
  } catch {
    return json({ error: "Not JSON" }, 400);
  }
  const name = alert?.chargerName ?? null;
  if ((name !== null && (typeof name !== "string" || name.length > 300)) || alert === null) {
    return json({ error: "Invalid alert" }, 400);
  }
  const lang = LANG_PATTERN.test(alert.lang ?? "") ? alert.lang : "en";
  const channel = alert.channel ?? "email";
  if (!CHANNELS.includes(channel) || (channel === "push" && !canPush(env))) {
    return json({ error: "Invalid channel" }, 400);
  }
  const limit = await limitOf(env, userId, now);
  // Reserves one of the account's slots in the same statement, so concurrent
  // requests can't go past the cap. A null limit (admins) allows any number.
  const saved = await env.DB.prepare(
    `INSERT INTO price_alerts (user_id, charger_id, channel, charger_name, lang, created_at)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE ? IS NULL OR (SELECT COUNT(DISTINCT charger_id) FROM price_alerts
                         WHERE user_id = ? AND charger_id != ?) < ?
     ON CONFLICT (user_id, charger_id, channel) DO UPDATE SET
       charger_name = excluded.charger_name, lang = excluded.lang
     RETURNING charger_id`
  )
    .bind(userId, id, channel, name, lang, now, limit, userId, id, limit)
    .first();
  if (!saved) {
    return json({ error: `At most ${limit} price alerts`, limit }, 409);
  }
  await env.DB.prepare(
    "DELETE FROM price_alerts WHERE user_id = ? AND charger_id = ? AND channel != ?"
  )
    .bind(userId, id, channel)
    .run();
  return json({ saved: id, limit });
};

const priceAlertsResponse = async (request, env, userId, now = Date.now()) => {
  const { pathname } = new URL(request.url);
  if (pathname === ALERTS_PATH) {
    if (request.method !== "GET") {
      return json({ error: "Method not allowed" }, 405);
    }
    const [alerts, limit] = await Promise.all([
      listAlerts(env.DB, userId),
      limitOf(env, userId, now),
    ]);
    return json({
      alerts,
      limit,
      pushKey: canPush(env) ? env.VAPID_PUBLIC_KEY : null,
    });
  }
  const id = decodeURIComponent(pathname.match(ALERT_PATH)[1]);
  if (!ID_PATTERN.test(id) || !PRICE_SOURCES[id.split(":")[0]]) {
    return json({ error: "Invalid charger ID" }, 400);
  }
  if (request.method === "PUT") {
    return saveAlert(request, env, userId, id, now);
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM price_alerts WHERE user_id = ? AND charger_id = ?")
      .bind(userId, id)
      .run();
    await env.DB.prepare(
      `DELETE FROM push_subscriptions WHERE user_id = ?1 AND NOT EXISTS
         (SELECT 1 FROM price_alerts WHERE user_id = ?1 AND channel = 'push')`
    )
      .bind(userId)
      .run();
    return json({ removed: id });
  }
  return json({ error: "Method not allowed" }, 405);
};

const startOfDay = (time) => Math.floor(time / DAY_MS) * DAY_MS;

// The admin page's alerts (#501): each alert, newest first, with its user's
// email, and the totals: alerts per channel, users with an alert, and the
// notifications sent today (UTC; an alert notifies at most once a day).
const ADMIN_ALERTS_PATH = "/api/admin/price-alerts";
const MAX_ADMIN_ALERTS = 200;
// With `chargerIds`, only those chargers' alerts and totals (a charger's
// admin page, src/charger-admin.js). Charger names are the merged
// charger's, as on the map.
const listAdminPriceAlerts = async (db, now = Date.now(), { chargerIds = null } = {}) => {
  const where = chargerIds ? "charger_id IN (SELECT value FROM json_each(?))" : "TRUE";
  const ids = chargerIds ? [JSON.stringify(chargerIds)] : [];
  const [{ results }, { results: channels }, users, notifiedToday] = await Promise.all([
    db
      .prepare(
        `SELECT a.charger_id, a.charger_name, a.channel, a.lang, a.created_at, a.notified_at,
           u.email
         FROM price_alerts a LEFT JOIN "user" u ON u.id = a.user_id
         WHERE ${chargerIds ? `a.${where}` : where}
         ORDER BY a.created_at DESC, a.charger_id, a.channel LIMIT ?`
      )
      .bind(...ids, MAX_ADMIN_ALERTS)
      .all(),
    db
      .prepare(
        `SELECT channel, COUNT(*) AS count FROM price_alerts WHERE ${where} GROUP BY channel`
      )
      .bind(...ids)
      .all(),
    db
      .prepare(`SELECT COUNT(DISTINCT user_id) AS count FROM price_alerts WHERE ${where}`)
      .bind(...ids)
      .first(),
    db
      .prepare(`SELECT COUNT(*) AS count FROM price_alerts WHERE ${where} AND notified_at >= ?`)
      .bind(...ids, startOfDay(now))
      .first(),
  ]);
  const byChannel = Object.fromEntries(CHANNELS.map((channel) => [channel, 0]));
  for (const row of channels) {
    byChannel[row.channel] = row.count;
  }
  return {
    total: channels.reduce((sum, row) => sum + row.count, 0),
    byChannel,
    users: users?.count ?? 0,
    notifiedToday: notifiedToday?.count ?? 0,
    alerts: await withMergedNames(
      db,
      results.map((row) => ({
        email: row.email,
        chargerId: row.charger_id,
        chargerName: row.charger_name,
        channel: row.channel,
        lang: row.lang,
        createdAt: row.created_at,
        notifiedAt: row.notified_at,
      }))
    ),
  };
};

const routes = [
  {
    name: "admin-price-alerts",
    limiter: "ADMIN_LIMITER",
    signedIn: true,
    admin: true,
    matches: (request, url) => request.method === "GET" && url.pathname === ADMIN_ALERTS_PATH,
    handle: async ({ env }) => json(await listAdminPriceAlerts(env.DB)),
  },
  {
    name: "price alerts",
    limiter: "FAVORITES_LIMITER",
    signedIn: true,
    matches: (request, url) => url.pathname === ALERTS_PATH || ALERT_PATH.test(url.pathname),
    handle: ({ request, env, userId }) => priceAlertsResponse(request, env, userId),
  },
];

export { FREE_LIMIT, MONTHLY_SPONSOR_LIMIT, listAdminPriceAlerts, priceAlertsResponse, routes };
