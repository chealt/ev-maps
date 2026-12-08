import { describe, expect, test } from "bun:test";
import { testD1 } from "@ev-maps/worker/test-d1";
import { isCheap, latestPriceHour, notifyCheapPrices } from "./price-alerts.js";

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

const addAlert = (
  env,
  chargerId,
  { userId = "u-ada", channel = "email", chargerName = null, lang = "en" } = {}
) => {
  env.DB.sqlite
    .query(
      "INSERT INTO price_alerts (user_id, charger_id, channel, charger_name, lang, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .run(userId, chargerId, channel, chargerName, lang, HOUR);
};

describe("isCheap", () => {
  test("close to the lowest of a range, never a steady price", () => {
    expect(isCheap({ current: 2.05, min: 2, max: 3 })).toBe(true);
    expect(isCheap({ current: 2.5, min: 2, max: 3 })).toBe(false);
    expect(isCheap({ current: 2, min: 2, max: 2 })).toBe(false);
    expect(isCheap({ current: null, min: 2, max: 3 })).toBe(false);
    expect(isCheap(null)).toBe(false);
  });
});

describe("latestPriceHour", () => {
  test("returns the latest gathered price hour, or null when none", async () => {
    const env = environment();
    expect(await latestPriceHour(env.DB)).toBe(HOUR);
    env.DB.sqlite.exec(`INSERT INTO charger_price_runs VALUES ('irve', ${HOUR + HOUR_MS})`);
    expect(await latestPriceHour(env.DB)).toBe(HOUR + HOUR_MS);
    env.DB.sqlite.exec("DELETE FROM charger_price_runs");
    expect(await latestPriceHour(env.DB)).toBeNull();
  });
});

describe("notifyCheapPrices", () => {
  const sender = () => {
    const sent = [];
    const send = async (env, email) => {
      sent.push(email);
    };
    return { sent, send: { email: send, push: send } };
  };

  test("emails the alerts of cheap chargers, once a day, using the latest price hour", async () => {
    const env = environment();
    prices(env, "eipa:1", 2);
    prices(env, "eipa:2", 3);
    addAlert(env, "eipa:1", { chargerName: "Rondo", lang: "en" });
    addAlert(env, "eipa:2", { userId: "u-bob" });
    const { sent, send } = sender();
    expect(await notifyCheapPrices(env, null, send)).toBe(1);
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
    expect(await notifyCheapPrices(env, null, send)).toBe(0);
  });

  test("returns 0 when no prices have been gathered yet", async () => {
    const env = environment();
    env.DB.sqlite.exec("DELETE FROM charger_price_runs");
    addAlert(env, "eipa:1");
    const { sent, send } = sender();
    expect(await notifyCheapPrices(env, null, send)).toBe(0);
    expect(sent).toEqual([]);
  });

  test("sends a user at most their daily limit", async () => {
    const env = environment();
    monthlySponsor(env, "u-ada");
    for (const id of ["eipa:1", "eipa:2", "eipa:3"]) {
      prices(env, id, 2);
      addAlert(env, id);
    }
    const { send } = sender();
    expect(await notifyCheapPrices(env, HOUR, send)).toBe(3);
    // Without the sponsorship, one a day: the next day sends one of three.
    env.DB.sqlite.exec("DELETE FROM sponsorships");
    env.DB.sqlite.exec(`UPDATE charger_price_runs SET recorded_at = ${HOUR + 24 * HOUR_MS}`);
    expect(await notifyCheapPrices(env, HOUR + 24 * HOUR_MS, send)).toBe(1);
  });

  test("sends every alert of a user at the admin email domain", async () => {
    const env = { ...environment(), ADMIN_EMAIL_DOMAIN: "chealt.com" };
    env.DB.sqlite.exec(`INSERT INTO "user" VALUES ('u-ceo', 'C', 'ceo@chealt.com', 1, NULL, 0, 0)`);
    for (const id of ["eipa:1", "eipa:2", "eipa:3"]) {
      prices(env, id, 2);
      addAlert(env, id, { userId: "u-ceo" });
    }
    const { send } = sender();
    expect(await notifyCheapPrices(env, HOUR, send)).toBe(3);
  });

  test("pushes push alerts, and tries again when no device got it", async () => {
    const env = environment();
    prices(env, "eipa:1", 2);
    addAlert(env, "eipa:1", { channel: "push" });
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
