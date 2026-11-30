import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import { sendPriceAlertWhatsApp } from "./whatsapp.js";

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
    TWILIO_WHATSAPP_FROM: "+15550000001",
    TWILIO_WHATSAPP_CONTENT_SID: "HX1",
  };
};

const fakeTwilio = (status) => {
  const requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url, form: Object.fromEntries(new URLSearchParams(init.body)) });
    return new Response("{}", { status });
  };
  return { requests, fetcher };
};

const alert = {
  userId: "u-ada",
  lang: "en",
  charger: "Rondo",
  price: "2.00 PLN/kWh",
  min: "1.90 PLN/kWh",
  url: "https://ev.chealt.com/en/",
};

describe("sendPriceAlertWhatsApp", () => {
  test("sends the alert's template to the user's number", async () => {
    const env = environment();
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    const { requests, fetcher } = fakeTwilio(201);
    expect(await sendPriceAlertWhatsApp(env, alert, fetcher)).toBe(true);
    expect(requests).toEqual([
      {
        url: "https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json",
        form: {
          To: "whatsapp:+48123456789",
          From: "whatsapp:+15550000001",
          ContentSid: "HX1",
          ContentVariables: JSON.stringify({
            1: "Rondo",
            2: "2.00 PLN/kWh",
            3: "https://ev.chealt.com/en/",
          }),
        },
      },
    ]);
  });

  test("sends through a Messaging Service", async () => {
    const env = { ...environment(), TWILIO_WHATSAPP_FROM: "MG1" };
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    const { requests, fetcher } = fakeTwilio(201);
    expect(await sendPriceAlertWhatsApp(env, alert, fetcher)).toBe(true);
    expect(requests[0].form.MessagingServiceSid).toBe("MG1");
    expect(requests[0].form.From).toBeUndefined();
  });

  test("delivers nothing without a number, the template, or when Twilio refuses", async () => {
    const env = environment();
    const { requests, fetcher } = fakeTwilio(400);
    expect(await sendPriceAlertWhatsApp(env, alert, fetcher)).toBe(false);
    expect(requests).toEqual([]);
    env.DB.sqlite.exec("INSERT INTO user_phones VALUES ('u-ada', '+48123456789', 1)");
    expect(await sendPriceAlertWhatsApp(env, alert, fetcher)).toBe(false);
    expect(requests).toHaveLength(1);
    delete env.TWILIO_WHATSAPP_CONTENT_SID;
    expect(await sendPriceAlertWhatsApp(env, alert, fetcher)).toBe(false);
    expect(requests).toHaveLength(1);
  });
});
