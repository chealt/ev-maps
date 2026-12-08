import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import { listAdminPriceAlerts, priceAlertsResponse } from "./price-alerts.js";

const HOUR_MS = 60 * 60 * 1000;
const HOUR = Date.UTC(2026, 10, 25, 12);

const environment = () => {
  const db = testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0002_auth.sql",
    "../migrations/0013_sponsorships.sql",
    "../migrations/0014_charger_prices.sql",
    "../migrations/0020_charger_price_schedules.sql",
    "../migrations/0016_price_alerts.sql",
    "../migrations/0017_push_subscriptions.sql"
  );
  db.sqlite.exec(`
    INSERT INTO "user" VALUES ('u-ada', 'Ada', 'ada@example.com', 1, NULL, 0, 0);
    INSERT INTO "user" VALUES ('u-bob', 'Bob', 'bob@example.com', 1, NULL, 0, 0);
    INSERT INTO charger_price_runs VALUES ('eipa', ${HOUR});
  `);
  return { DB: db, VAPID_PUBLIC_KEY: "public-key", VAPID_PRIVATE_KEY: "private-key" };
};

const monthlySponsor = (env, userId) =>
  env.DB.sqlite
    .query(
      `INSERT INTO sponsorships (platform, platform_id, created_at, monthly, user_id)
       VALUES ('github-sponsors', ?, '2026-01-01T00:00:00Z', 1, ?)`
    )
    .run(`p-${userId}`, userId);

const call = (env, method, path, body, userId = "u-ada") =>
  priceAlertsResponse(
    new Request(`https://ev.test${path}`, {
      method,
      body: body && JSON.stringify(body),
    }),
    env,
    userId,
    HOUR
  );

describe("price alerts API", () => {
  test("sets, lists and removes an alert", async () => {
    const env = environment();
    const saved = await call(env, "PUT", "/api/price-alerts/eipa:1", {
      chargerName: "Rondo",
      lang: "pl",
    });
    expect(saved.status).toBe(200);
    expect(await (await call(env, "GET", "/api/price-alerts")).json()).toEqual({
      alerts: [{ chargerId: "eipa:1", chargerName: "Rondo", channel: "email", createdAt: HOUR }],
      limit: 1,
      pushKey: "public-key",
    });
    await call(env, "DELETE", "/api/price-alerts/eipa:1");
    expect((await (await call(env, "GET", "/api/price-alerts")).json()).alerts).toEqual([]);
  });

  test("allows one alert, or ten for monthly sponsors", async () => {
    const env = environment();
    await call(env, "PUT", "/api/price-alerts/eipa:1", {});
    // The same one again is fine.
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", {})).status).toBe(200);
    expect((await call(env, "PUT", "/api/price-alerts/eipa:2", {})).status).toBe(409);
    monthlySponsor(env, "u-ada");
    expect((await call(env, "PUT", "/api/price-alerts/eipa:2", {})).status).toBe(200);
    expect((await (await call(env, "GET", "/api/price-alerts")).json()).limit).toBe(10);
  });

  test("gives users at the admin email domain no limit", async () => {
    const env = { ...environment(), ADMIN_EMAIL_DOMAIN: "chealt.com" };
    env.DB.sqlite.exec(`INSERT INTO "user" VALUES ('u-ceo', 'C', 'ceo@chealt.com', 1, NULL, 0, 0)`);
    for (const id of ["eipa:1", "eipa:2", "eipa:3"]) {
      expect((await call(env, "PUT", `/api/price-alerts/${id}`, {}, "u-ceo")).status).toBe(200);
    }
    const { limit } = await (
      await call(env, "GET", "/api/price-alerts", undefined, "u-ceo")
    ).json();
    expect(limit).toBeNull();
  });

  test("keeps one channel a charger, and push only with VAPID keys", async () => {
    const env = environment();
    await call(env, "PUT", "/api/price-alerts/eipa:1", {});
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" })).status).toBe(
      200
    );
    const { alerts } = await (await call(env, "GET", "/api/price-alerts")).json();
    expect(alerts.map((alert) => alert.channel)).toEqual(["push"]);
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "fax" })).status).toBe(
      400
    );
    delete env.VAPID_PRIVATE_KEY;
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" })).status).toBe(
      400
    );
    expect((await (await call(env, "GET", "/api/price-alerts")).json()).pushKey).toBeNull();
  });

  test("drops the push subscriptions with the last push alert", async () => {
    const env = environment();
    env.DB.sqlite.exec(
      "INSERT INTO push_subscriptions VALUES ('https://push.example/1', 'u-ada', 'k', 'a', 1)"
    );
    await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" });
    await call(env, "DELETE", "/api/price-alerts/eipa:1");
    expect(env.DB.sqlite.query("SELECT * FROM push_subscriptions").all()).toEqual([]);
  });

  test("refuses chargers without live prices", async () => {
    const env = environment();
    expect((await call(env, "PUT", "/api/price-alerts/ocm:1", {})).status).toBe(400);
  });
});

describe("listAdminPriceAlerts", () => {
  test("lists the alerts with their users, and the totals", async () => {
    const env = environment();
    env.DB.sqlite.exec(`
      INSERT INTO price_alerts VALUES ('u-ada', 'eipa:1', 'email', 'Rondo', 'pl', ${HOUR - 2}, ${HOUR - HOUR_MS});
      INSERT INTO price_alerts VALUES ('u-ada', 'eipa:1', 'push', 'Rondo', 'pl', ${HOUR - 1}, NULL);
      INSERT INTO price_alerts VALUES ('u-bob', 'eipa:2', 'email', NULL, 'en', ${HOUR}, ${HOUR - 2 * 24 * HOUR_MS});
    `);
    const data = await listAdminPriceAlerts(env.DB, HOUR);
    expect(data).toMatchObject({
      total: 3,
      byChannel: { email: 2, push: 1 },
      users: 2,
      notifiedToday: 1,
    });
    expect(data.alerts.map((alert) => [alert.email, alert.channel])).toEqual([
      ["bob@example.com", "email"],
      ["ada@example.com", "push"],
      ["ada@example.com", "email"],
    ]);
    expect(data.alerts[2]).toEqual({
      email: "ada@example.com",
      chargerId: "eipa:1",
      chargerName: "Rondo",
      channel: "email",
      lang: "pl",
      createdAt: HOUR - 2,
      notifiedAt: HOUR - HOUR_MS,
    });
  });

  test("has empty totals without alerts", async () => {
    const data = await listAdminPriceAlerts(environment().DB, HOUR);
    expect(data).toEqual({
      total: 0,
      byChannel: { email: 0, push: 0 },
      users: 0,
      notifiedToday: 0,
      alerts: [],
    });
  });
});
