import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import { phoneResponse, sendPriceAlertSms } from "./sms.js";

const NOW = Date.UTC(2026, 10, 30, 12);

const environment = () => {
  const db = testD1(
    "../migrations/0002_auth.sql",
    "../migrations/0016_price_alerts.sql",
    "../migrations/0018_user_phones.sql"
  );
  db.sqlite.exec(`INSERT INTO "user" VALUES ('u-ada', 'Ada', 'ada@example.com', 1, NULL, 0, 0)`);
  return {
    DB: db,
    TWILIO_ACCOUNT_SID: "AC1",
    TWILIO_AUTH_TOKEN: "token",
    TWILIO_VERIFY_SERVICE_SID: "VA1",
    TWILIO_SMS_FROM: "+15550000000",
  };
};

// Twilio's API: answers each request with `respond(url, form)`, and keeps
// what it was sent.
const fakeTwilio = (respond = () => Response.json({ status: "approved" })) => {
  const requests = [];
  const fetcher = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(init.body));
    requests.push({ url, form, authorization: init.headers.authorization });
    return respond(url, form);
  };
  return { requests, fetcher };
};

const call = (env, method, body, fetcher) =>
  phoneResponse(
    new Request("https://ev.test/api/phone", { method, body: body && JSON.stringify(body) }),
    env,
    "u-ada",
    NOW,
    fetcher
  );

const phones = (env) => env.DB.sqlite.query("SELECT * FROM user_phones").all();

describe("phone API", () => {
  test("texts a code, and keeps the number once it's right", async () => {
    const env = environment();
    const { requests, fetcher } = fakeTwilio((url, form) =>
      Response.json({ status: form.Code === "123456" ? "approved" : "pending" })
    );
    expect((await call(env, "PUT", { phone: "+48123456789" }, fetcher)).status).toBe(200);
    expect(requests[0]).toEqual({
      url: "https://verify.twilio.com/v2/Services/VA1/Verifications",
      form: { To: "+48123456789", Channel: "sms" },
      authorization: `Basic ${btoa("AC1:token")}`,
    });
    const wrong = await call(env, "POST", { phone: "+48123456789", code: "000000" }, fetcher);
    expect(wrong.status).toBe(400);
    expect(phones(env)).toEqual([]);
    const right = await call(env, "POST", { phone: "+48123456789", code: "123456" }, fetcher);
    expect(await right.json()).toEqual({ phone: "+48123456789" });
    expect(requests[2].url).toBe("https://verify.twilio.com/v2/Services/VA1/VerificationCheck");
    expect(phones(env)).toEqual([{ user_id: "u-ada", phone: "+48123456789", verified_at: NOW }]);
  });

  test("refuses invalid numbers, expired codes and missing Twilio", async () => {
    const env = environment();
    const { requests, fetcher } = fakeTwilio(() => new Response("", { status: 404 }));
    expect((await call(env, "PUT", { phone: "123" }, fetcher)).status).toBe(400);
    expect(
      (await call(env, "POST", { phone: "+48123456789", code: "123456" }, fetcher)).status
    ).toBe(400);
    expect(requests).toHaveLength(1);
    delete env.TWILIO_AUTH_TOKEN;
    expect((await call(env, "PUT", { phone: "+48123456789" }, fetcher)).status).toBe(404);
  });

  test("removes the number with the SMS and WhatsApp alerts", async () => {
    const env = environment();
    env.DB.sqlite.exec(`
      INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1);
      INSERT INTO price_alerts (user_id, charger_id, channel, created_at)
        VALUES ('u-ada', 'eipa:1', 'sms', 1), ('u-ada', 'eipa:2', 'email', 1),
          ('u-ada', 'eipa:3', 'whatsapp', 1);
    `);
    await call(env, "DELETE");
    expect(phones(env)).toEqual([]);
    expect(
      env.DB.sqlite
        .query("SELECT channel FROM price_alerts")
        .all()
        .map((row) => row.channel)
    ).toEqual(["email"]);
  });
});

describe("sendPriceAlertSms", () => {
  const alert = {
    userId: "u-ada",
    lang: "en",
    charger: "Rondo",
    price: "2.00 PLN/kWh",
    min: "1.90 PLN/kWh",
    url: "https://ev.chealt.com/en/",
  };

  test("texts the alert to the user's number", async () => {
    const env = environment();
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    const { requests, fetcher } = fakeTwilio(() => Response.json({ sid: "SM1" }, { status: 201 }));
    expect(await sendPriceAlertSms(env, alert, fetcher)).toBe(true);
    expect(requests[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
    expect(requests[0].form).toEqual({
      To: "+48123456789",
      From: "+15550000000",
      Body: "Rondo is at 2.00 PLN/kWh now, close to its lowest price of the last 30 days (1.90 PLN/kWh).\nhttps://ev.chealt.com/en/",
    });
  });

  test("delivers nothing without a number, Twilio, or when it refuses", async () => {
    const env = environment();
    const { requests, fetcher } = fakeTwilio(() => new Response("", { status: 500 }));
    expect(await sendPriceAlertSms(env, alert, fetcher)).toBe(false);
    expect(requests).toEqual([]);
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    expect(await sendPriceAlertSms(env, alert, fetcher)).toBe(false);
    delete env.TWILIO_SMS_FROM;
    expect(await sendPriceAlertSms(env, alert, fetcher)).toBe(false);
  });
});
