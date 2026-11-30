import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import {
  isCheap,
  listAdminPriceAlerts,
  notifyCheapPrices,
  priceAlertsResponse,
} from "./price-alerts.js";

const HOUR_MS = 60 * 60 * 1000;
const HOUR = Date.UTC(2026, 10, 25, 12);

const environment = () => {
  const db = testD1(
    "../migrations/0002_auth.sql",
    "../migrations/0013_sponsorships.sql",
    "../migrations/0014_charger_prices.sql",
    "../migrations/0016_price_alerts.sql",
    "../migrations/0017_push_subscriptions.sql",
    "../migrations/0018_user_phones.sql"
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

// A charger at 3 for 10 days, then at `now` from `HOUR`.
const prices = (env, chargerId, now) => {
  env.DB.sqlite
    .query("INSERT INTO charger_prices VALUES (?, ?, ?), (?, ?, ?), (?, ?, ?)")
    .run(
      chargerId,
      HOUR - 240 * HOUR_MS,
      3,
      chargerId,
      HOUR - 100 * HOUR_MS,
      2,
      chargerId,
      HOUR,
      now
    );
};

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
      sms: false,
      whatsapp: false,
      phone: null,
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

  test("keeps one channel a charger, and push only with VAPID keys", async () => {
    const env = environment();
    await call(env, "PUT", "/api/price-alerts/eipa:1", {});
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" })).status).toBe(
      200
    );
    const { alerts } = await (await call(env, "GET", "/api/price-alerts")).json();
    expect(alerts.map((alert) => alert.channel)).toEqual(["push"]);
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "sms" })).status).toBe(
      400
    );
    delete env.VAPID_PRIVATE_KEY;
    expect((await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" })).status).toBe(
      400
    );
    expect((await (await call(env, "GET", "/api/price-alerts")).json()).pushKey).toBeNull();
  });

  test("sets SMS alerts only with Twilio and a confirmed phone", async () => {
    const env = environment();
    const sms = () => call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "sms" });
    Object.assign(env, {
      TWILIO_ACCOUNT_SID: "AC1",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_VERIFY_SERVICE_SID: "VA1",
      TWILIO_SMS_FROM: "+15550000000",
    });
    expect((await sms()).status).toBe(400);
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    expect((await sms()).status).toBe(200);
    const data = await (await call(env, "GET", "/api/price-alerts")).json();
    expect([data.sms, data.phone, data.alerts[0].channel]).toEqual([true, "+48123456789", "sms"]);
    delete env.TWILIO_SMS_FROM;
    expect((await sms()).status).toBe(400);
  });

  test("sets WhatsApp alerts only with its Twilio sender and a confirmed phone", async () => {
    const env = environment();
    const whatsapp = () => call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "whatsapp" });
    Object.assign(env, {
      TWILIO_ACCOUNT_SID: "AC1",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_VERIFY_SERVICE_SID: "VA1",
      TWILIO_SMS_FROM: "+15550000000",
    });
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    expect((await whatsapp()).status).toBe(400);
    env.TWILIO_WHATSAPP_FROM = "+15550000001";
    env.TWILIO_WHATSAPP_CONTENT_SID = "HX1";
    expect((await whatsapp()).status).toBe(200);
    const data = await (await call(env, "GET", "/api/price-alerts")).json();
    expect([data.whatsapp, data.alerts[0].channel]).toEqual([true, "whatsapp"]);
    env.DB.sqlite.exec("DELETE FROM user_phones");
    expect((await whatsapp()).status).toBe(400);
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

describe("isCheap", () => {
  test("close to the lowest of a range, never a steady price", () => {
    expect(isCheap({ current: 2.05, min: 2, max: 3 })).toBe(true);
    expect(isCheap({ current: 2.5, min: 2, max: 3 })).toBe(false);
    expect(isCheap({ current: 2, min: 2, max: 2 })).toBe(false);
    expect(isCheap({ current: null, min: 2, max: 3 })).toBe(false);
    expect(isCheap(null)).toBe(false);
  });
});

describe("notifyCheapPrices", () => {
  const sender = () => {
    const sent = [];
    const send = async (env, email) => {
      sent.push(email);
    };
    return { sent, send: { email: send, push: send, sms: send, whatsapp: send } };
  };

  test("emails the alerts of cheap chargers, once a day", async () => {
    const env = environment();
    prices(env, "eipa:1", 2);
    prices(env, "eipa:2", 3);
    await call(env, "PUT", "/api/price-alerts/eipa:1", { chargerName: "Rondo", lang: "en" });
    await call(env, "PUT", "/api/price-alerts/eipa:2", {}, "u-bob");
    const { sent, send } = sender();
    expect(await notifyCheapPrices(env, HOUR, send)).toBe(1);
    expect(sent).toEqual([
      {
        email: "ada@example.com",
        userId: "u-ada",
        lang: "en",
        charger: "Rondo",
        price: "2.00 PLN/kWh",
        min: "2.00 PLN/kWh",
        url: "https://ev.chealt.com/en/",
      },
    ]);
    expect(await notifyCheapPrices(env, HOUR, send)).toBe(0);
  });

  test("sends a user at most their daily limit", async () => {
    const env = environment();
    monthlySponsor(env, "u-ada");
    for (const id of ["eipa:1", "eipa:2", "eipa:3"]) {
      prices(env, id, 2);
      await call(env, "PUT", `/api/price-alerts/${id}`, {});
    }
    const { send } = sender();
    expect(await notifyCheapPrices(env, HOUR, send)).toBe(3);
    // Without the sponsorship, one a day: the next day sends one of three.
    env.DB.sqlite.exec("DELETE FROM sponsorships");
    env.DB.sqlite.exec(`UPDATE charger_price_runs SET recorded_at = ${HOUR + 24 * HOUR_MS}`);
    expect(await notifyCheapPrices(env, HOUR + 24 * HOUR_MS, send)).toBe(1);
  });

  test("pushes push alerts, and tries again when no device got it", async () => {
    const env = environment();
    prices(env, "eipa:1", 2);
    await call(env, "PUT", "/api/price-alerts/eipa:1", { channel: "push" });
    const pushed = [];
    let delivered = false;
    const push = async (env, alert) => {
      pushed.push(alert.userId);
      return delivered;
    };
    expect(await notifyCheapPrices(env, HOUR, { push })).toBe(0);
    delivered = true;
    expect(await notifyCheapPrices(env, HOUR, { push })).toBe(1);
    expect(pushed).toEqual(["u-ada", "u-ada"]);
  });
});

describe("listAdminPriceAlerts", () => {
  test("lists the alerts with their users, and the totals", async () => {
    const env = environment();
    env.DB.sqlite.exec(`
      INSERT INTO price_alerts VALUES ('u-ada', 'eipa:1', 'email', 'Rondo', 'pl', ${HOUR - 2}, ${HOUR - HOUR_MS});
      INSERT INTO price_alerts VALUES ('u-ada', 'eipa:1', 'sms', 'Rondo', 'pl', ${HOUR - 1}, NULL);
      INSERT INTO price_alerts VALUES ('u-bob', 'eipa:2', 'email', NULL, 'en', ${HOUR}, ${HOUR - 2 * 24 * HOUR_MS});
    `);
    const data = await listAdminPriceAlerts(env.DB, HOUR);
    expect(data).toMatchObject({
      total: 3,
      byChannel: { email: 2, push: 0, sms: 1, whatsapp: 0 },
      users: 2,
      notifiedToday: 1,
    });
    expect(data.alerts.map((alert) => [alert.email, alert.channel])).toEqual([
      ["bob@example.com", "email"],
      ["ada@example.com", "sms"],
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
      byChannel: { email: 0, push: 0, sms: 0, whatsapp: 0 },
      users: 0,
      notifiedToday: 0,
      alerts: [],
    });
  });
});
