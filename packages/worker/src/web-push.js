// Web Push for cheap price alerts (#479): the devices' push subscriptions,
// and sending to them with VAPID (RFC 8292) and an encrypted payload (RFC
// 8291, aes128gcm), with Web Crypto only.
//
// - PUT /api/push-subscriptions: stores this device's subscription, the
//   PushSubscription's JSON ({ endpoint, keys: { p256dh, auth } }) (signed in)
// - DELETE /api/push-subscriptions: removes it, with { endpoint }
//
// The keys are the VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY Worker secrets
// (base64url: the uncompressed P-256 point, and its private scalar; made by
// scripts/vapid-keys.js, see docs/DEPLOYMENT.md). Without them, push isn't
// offered (GET /api/price-alerts's pushKey is null) and nothing is sent.

import { PRICE_ALERT_MESSAGES, fill } from "@ev-maps/email-worker/email";

const SUBSCRIPTIONS_PATH = "/api/push-subscriptions";
const MAX_BODY_BYTES = 2 * 1024;
const MAX_ENDPOINT_LENGTH = 1000;
const KEY_PATTERN = /^[\w-]{16,200}$/;
// How long a push service keeps a notification for an offline device: the
// price may not last much longer.
const TTL_SECONDS = 6 * 60 * 60;
const JWT_LIFETIME_SECONDS = 12 * 60 * 60;
const RECORD_SIZE = 4096;

const encoder = new TextEncoder();

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const toBase64Url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const concat = (...parts) => {
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
};

const hmac = async (key, data) =>
  new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
      data
    )
  );

// HKDF with one block of output, which is all RFC 8291 needs.
const hkdf = async (salt, ikm, info, length) =>
  (await hmac(await hmac(salt, ikm), concat(info, new Uint8Array([1])))).slice(0, length);

const canPush = (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

// The payload encrypted to the subscription (RFC 8291): one aes128gcm record.
const encryptPayload = async (
  { p256dh, auth },
  payload,
  salt = crypto.getRandomValues(new Uint8Array(16))
) => {
  const userPublic = fromBase64Url(p256dh);
  const serverKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "ECDH",
        public: await crypto.subtle.importKey(
          "raw",
          userPublic,
          { name: "ECDH", namedCurve: "P-256" },
          false,
          []
        ),
      },
      serverKeys.privateKey,
      256
    )
  );
  const ikm = await hkdf(
    fromBase64Url(auth),
    shared,
    concat(encoder.encode("WebPush: info\0"), userPublic, serverPublic),
    32
  );
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]),
    // The padding delimiter of the last (only) record.
    concat(encoder.encode(payload), new Uint8Array([2]))
  );
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = serverPublic.length;
  return concat(header, serverPublic, new Uint8Array(ciphertext));
};

// The VAPID JWT for the push service at `audience` (RFC 8292), signed
// ES256 with the private key.
const vapidToken = async (env, audience, now = Date.now()) => {
  const publicKey = fromBase64Url(env.VAPID_PUBLIC_KEY);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(publicKey.slice(1, 33)),
      y: toBase64Url(publicKey.slice(33, 65)),
      d: env.VAPID_PRIVATE_KEY,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const part = (data) => toBase64Url(encoder.encode(JSON.stringify(data)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: audience,
    exp: Math.floor(now / 1000) + JWT_LIFETIME_SECONDS,
    sub: env.VAPID_SUBJECT || "https://ev.chealt.com",
  })}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    encoder.encode(unsigned)
  );
  return `${unsigned}.${toBase64Url(signature)}`;
};

// Sends `payload` to one subscription; resolves to the push service's
// response.
const sendPush = async (env, subscription, payload, fetcher = fetch) => {
  const { origin } = new URL(subscription.endpoint);
  return fetcher(subscription.endpoint, {
    method: "POST",
    headers: {
      authorization: `vapid t=${await vapidToken(env, origin)}, k=${env.VAPID_PUBLIC_KEY}`,
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(TTL_SECONDS),
      urgency: "normal",
    },
    body: await encryptPayload(subscription, payload),
  });
};

// The price alert's notification, to every device of the user. True when
// one got it; subscriptions their push service says are gone are removed.
const sendPriceAlertPush = async (
  env,
  { userId, lang, charger, price, min, url },
  fetcher = fetch
) => {
  if (!canPush(env)) {
    console.log(`Price alert push for ${userId} (no VAPID keys configured): ${charger} ${price}`);
    return false;
  }
  const messages = PRICE_ALERT_MESSAGES[lang] ?? PRICE_ALERT_MESSAGES.en;
  const values = { charger, price, min, url };
  const payload = JSON.stringify({
    title: fill(messages.subject, values),
    body: fill(messages.text.split("\n\n")[0], values),
    url,
  });
  const { results } = await env.DB.prepare(
    "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?"
  )
    .bind(userId)
    .all();
  let delivered = false;
  for (const subscription of results) {
    const response = await sendPush(env, subscription, payload, fetcher);
    if (response.ok) {
      delivered = true;
    } else if (response.status === 404 || response.status === 410) {
      await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?")
        .bind(subscription.endpoint)
        .run();
    } else {
      console.error(`Push failed: HTTP ${response.status}`);
    }
  }
  return delivered;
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

const isEndpoint = (endpoint) => {
  if (typeof endpoint !== "string" || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  try {
    return new URL(endpoint).protocol === "https:";
  } catch {
    return false;
  }
};

const subscriptionsResponse = async (request, env, userId, now = Date.now()) => {
  const body = await readBody(request);
  if (!isEndpoint(body?.endpoint)) {
    return json({ error: "Invalid subscription" }, 400);
  }
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
      .bind(body.endpoint, userId)
      .run();
    return json({ removed: true });
  }
  if (request.method !== "PUT") {
    return json({ error: "Method not allowed" }, 405);
  }
  const { p256dh, auth } = body.keys ?? {};
  if (!KEY_PATTERN.test(p256dh ?? "") || !KEY_PATTERN.test(auth ?? "")) {
    return json({ error: "Invalid subscription" }, 400);
  }
  // A device signed in to another account moves to this one.
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`
  )
    .bind(body.endpoint, userId, p256dh, auth, now)
    .run();
  return json({ saved: true });
};

const routes = [
  {
    name: "push subscriptions",
    limiter: "FAVORITES_LIMITER",
    signedIn: true,
    matches: (request, url) => url.pathname === SUBSCRIPTIONS_PATH,
    handle: ({ request, env, userId }) => subscriptionsResponse(request, env, userId),
  },
];

export {
  canPush,
  encryptPayload,
  fromBase64Url,
  routes,
  sendPriceAlertPush,
  subscriptionsResponse,
  toBase64Url,
  vapidToken,
};
