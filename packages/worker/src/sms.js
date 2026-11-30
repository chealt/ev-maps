// SMS for cheap price alerts (#480), through Twilio: the user's phone
// number, confirmed with a code (Twilio Verify), and the alerts sent to it
// (the Messages API).
//
// - PUT /api/phone: { phone } (E.164, e.g. "+48123456789"): texts a code to
//   it (signed in)
// - POST /api/phone: { phone, code }: keeps the number once the code is
//   right; 400 when it isn't
// - DELETE /api/phone: removes the number and the user's SMS and WhatsApp
//   alerts (src/whatsapp.js)
//
// The Worker's TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN secrets, the
// TWILIO_VERIFY_SERVICE_SID of the Verify service and TWILIO_SMS_FROM, the
// number (or Messaging Service SID) texts come from (see docs/DEPLOYMENT.md).
// Without them, SMS isn't offered (GET /api/price-alerts's sms is false)
// and nothing is sent.

import { PRICE_ALERT_MESSAGES, fill } from "./email.js";

const PHONE_PATH = "/api/phone";
const MAX_BODY_BYTES = 1024;
const PHONE_PATTERN = /^\+[1-9]\d{6,14}$/;
const CODE_PATTERN = /^\d{4,10}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const canSms = (env) =>
  Boolean(
    env.TWILIO_ACCOUNT_SID &&
    env.TWILIO_AUTH_TOKEN &&
    env.TWILIO_VERIFY_SERVICE_SID &&
    env.TWILIO_SMS_FROM
  );

// A form POST to Twilio's API at `url`; resolves to its response.
const twilio = (env, url, form, fetcher = fetch) =>
  fetcher(url, {
    method: "POST",
    headers: {
      authorization: `Basic ${btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`)}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form),
  });

const verifyUrl = (env, path) =>
  `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/${path}`;

const phoneOf = async (db, userId) =>
  (await db.prepare("SELECT phone FROM user_phones WHERE user_id = ?").bind(userId).first())
    ?.phone ?? null;

// Texts `body` to `to`; true when Twilio took it.
const sendSms = async (env, to, body, fetcher = fetch) => {
  const from = env.TWILIO_SMS_FROM;
  const response = await twilio(
    env,
    `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
    { To: to, Body: body, [from.startsWith("MG") ? "MessagingServiceSid" : "From"]: from },
    fetcher
  );
  if (!response.ok) {
    console.error(`SMS failed: HTTP ${response.status}`);
  }
  return response.ok;
};

// The price alert's text, to the user's number. True when Twilio took it;
// false without SMS set up or a number.
const sendPriceAlertSms = async (
  env,
  { userId, lang, charger, price, min, url },
  fetcher = fetch
) => {
  if (!canSms(env)) {
    console.log(`Price alert SMS for ${userId} (no Twilio configured): ${charger} ${price}`);
    return false;
  }
  const phone = await phoneOf(env.DB, userId);
  if (!phone) {
    return false;
  }
  const messages = PRICE_ALERT_MESSAGES[lang] ?? PRICE_ALERT_MESSAGES.en;
  const values = { charger, price, min, url };
  return sendSms(env, phone, `${fill(messages.text.split("\n\n")[0], values)}\n${url}`, fetcher);
};

const readBody = async (request) => {
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return null;
  }
  try {
    return JSON.parse(body || "null");
  } catch {
    return null;
  }
};

const phoneResponse = async (request, env, userId, now = Date.now(), fetcher = fetch) => {
  if (request.method === "DELETE") {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM user_phones WHERE user_id = ?").bind(userId),
      env.DB.prepare(
        "DELETE FROM price_alerts WHERE user_id = ? AND channel IN ('sms', 'whatsapp')"
      ).bind(userId),
    ]);
    return json({ removed: true });
  }
  if (request.method !== "PUT" && request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }
  if (!canSms(env)) {
    return json({ error: "No SMS" }, 404);
  }
  const body = await readBody(request);
  if (!PHONE_PATTERN.test(body?.phone ?? "")) {
    return json({ error: "Invalid phone number" }, 400);
  }
  if (request.method === "PUT") {
    const response = await twilio(
      env,
      verifyUrl(env, "Verifications"),
      { To: body.phone, Channel: "sms" },
      fetcher
    );
    if (!response.ok) {
      console.error(`Phone verification failed: HTTP ${response.status}`);
      // Twilio refuses numbers it can't text with a 400.
      return json({ error: "Could not send the code" }, response.status === 400 ? 400 : 502);
    }
    return json({ sent: true });
  }
  if (!CODE_PATTERN.test(body.code ?? "")) {
    return json({ error: "Wrong code" }, 400);
  }
  const response = await twilio(
    env,
    verifyUrl(env, "VerificationCheck"),
    { To: body.phone, Code: body.code },
    fetcher
  );
  // A 404 is a code that expired or was used up.
  const check = response.ok ? await response.json() : null;
  if (check?.status !== "approved") {
    if (!response.ok && response.status !== 404) {
      console.error(`Phone verification check failed: HTTP ${response.status}`);
    }
    return json({ error: "Wrong code" }, 400);
  }
  await env.DB.prepare(
    `INSERT INTO user_phones (user_id, phone, verified_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET phone = excluded.phone, verified_at = excluded.verified_at`
  )
    .bind(userId, body.phone, now)
    .run();
  return json({ phone: body.phone });
};

const routes = [
  {
    name: "phone",
    // Each code is a text: as few as sign-in links.
    limiter: "EMAIL_LIMITER",
    signedIn: true,
    matches: (request, url) => url.pathname === PHONE_PATH,
    handle: ({ request, env, userId }) => phoneResponse(request, env, userId),
  },
];

export { canSms, phoneOf, phoneResponse, routes, sendPriceAlertSms, sendSms, twilio };
