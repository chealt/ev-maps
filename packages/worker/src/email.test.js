import { describe, expect, mock, spyOn, test } from "bun:test";
import {
  MESSAGES_LANGUAGES,
  PRICE_ALERT_MESSAGES,
  canSendEmail,
  languageOf,
  sendPriceAlertEmail,
  sendSignInLink,
} from "./email.js";

const link = (callbackURL) =>
  `https://ev.chealt.com/api/auth/magic-link/verify?token=t&callbackURL=${encodeURIComponent(callbackURL)}`;

describe("languageOf", () => {
  test("takes the language from the page the link returns to", () => {
    expect(languageOf(link("/hu/hu/"))).toBe("hu");
    expect(languageOf(link("/pl/"))).toBe("pl");
    expect(languageOf(link("/"))).toBe("en");
    expect(languageOf(link("/xx/"))).toBe("en");
  });
});

describe("sendSignInLink", () => {
  test("sends it with Resend, in the page's language", async () => {
    const sent = [];
    const fetcher = async (url, init) => {
      sent.push({ url, init });
      return new Response("{}", { status: 200 });
    };
    const env = { RESEND_API_KEY: "key", EMAIL_FROM: "EV Maps <sign-in@chealt.com>" };
    expect(canSendEmail(env)).toBe(true);
    await sendSignInLink(env, { email: "ada@example.com", url: link("/pl/") }, fetcher);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.resend.com/emails");
    expect(sent[0].init.headers.authorization).toBe("Bearer key");
    const body = JSON.parse(sent[0].init.body);
    expect(body).toMatchObject({
      to: "ada@example.com",
      subject: "Twój link do logowania w EV Maps",
    });
    expect(body.text).toContain(link("/pl/"));
  });

  test("only logs the link without an email service", async () => {
    expect(canSendEmail({})).toBe(false);
    const logged = [];
    const log = spyOn(console, "log").mockImplementation((text) => logged.push(text));
    const fetcher = mock(async () => new Response("{}"));
    try {
      await sendSignInLink({}, { email: "ada@example.com", url: link("/") }, fetcher);
    } finally {
      log.mockRestore();
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain(link("/"));
  });
});

describe("sendPriceAlertEmail", () => {
  test("sends it in the alert's language, with the prices filled in", async () => {
    const sent = [];
    const fetcher = async (url, init) => {
      sent.push(JSON.parse(init.body));
      return new Response("{}", { status: 200 });
    };
    await sendPriceAlertEmail(
      { RESEND_API_KEY: "key", EMAIL_FROM: "EV Maps <sign-in@chealt.com>" },
      {
        email: "ada@example.com",
        lang: "hu",
        charger: "Rondo",
        price: "2.00 PLN/kWh",
        min: "1.95 PLN/kWh",
        url: "https://ev.chealt.com/hu/",
      },
      fetcher
    );
    expect(sent[0].subject).toBe("Most olcsó a töltés itt: Rondo");
    expect(sent[0].text).toContain("2.00 PLN/kWh");
    expect(sent[0].text).toContain("1.95 PLN/kWh");
    expect(sent[0].text).toContain("https://ev.chealt.com/hu/");
  });

  test("has the sign-in email's languages", () => {
    expect(Object.keys(PRICE_ALERT_MESSAGES).sort()).toEqual(MESSAGES_LANGUAGES);
  });
});
