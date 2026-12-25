// Web Push subscriptions for cheap price alerts (#479): stores and removes
// each device's PushSubscription. Sending lives in
// packages/notifications-worker/src/web-push.js.
//
// - PUT /api/push-subscriptions: stores this device's subscription, the
//   PushSubscription's JSON ({ endpoint, keys: { p256dh, auth } }) (signed in)
// - DELETE /api/push-subscriptions: removes it, with { endpoint }
//
// The keys are the VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY Worker secrets
// (base64url: the uncompressed P-256 point, and its private scalar; made by
// scripts/vapid-keys.js, see docs/DEPLOYMENT.md). Without them, push isn't
// offered (GET /api/price-alerts's pushKey is null).
//
// An account may keep only MAX_SUBSCRIPTIONS devices: the endpoint is unique,
// so without a cap a signed-in account could add a row per request and grow
// D1 without bound.
//
// A subscription's endpoint is client-supplied, and the notifications Worker
// later POSTs to it. Only the browser push services' endpoints are accepted,
// so a subscription can't make that Worker request an arbitrary host (SSRF).

const SUBSCRIPTIONS_PATH = "/api/push-subscriptions";
const MAX_BODY_BYTES = 2 * 1024;
const MAX_ENDPOINT_LENGTH = 1000;
const MAX_SUBSCRIPTIONS = 20;
const KEY_PATTERN = /^[\w-]{16,200}$/;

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

const canPush = (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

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

// The push services browsers use: Chrome/Edge/Opera (FCM), Firefox
// (Mozilla), Safari (Apple) and Edge on Windows (WNS).
const PUSH_ENDPOINT_HOSTS = new Set([
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
]);
const PUSH_ENDPOINT_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

const isEndpoint = (endpoint) => {
  if (typeof endpoint !== "string" || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const host = url.hostname;
  return (
    url.protocol === "https:" &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    (PUSH_ENDPOINT_HOSTS.has(host) ||
      PUSH_ENDPOINT_SUFFIXES.some((suffix) => host.endsWith(suffix)))
  );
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
  // A device signed in to another account moves to this one. The insert only
  // runs while the account has room, so concurrent requests can't exceed the
  // cap; updating a device the account already keeps is always allowed.
  const saved = await env.DB.prepare(
    `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at)
     SELECT ?, ?, ?, ?, ?
     WHERE (SELECT COUNT(*) FROM push_subscriptions
            WHERE user_id = ? AND endpoint <> ?) < ?
     ON CONFLICT (endpoint) DO UPDATE SET
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth
     RETURNING endpoint`
  )
    .bind(body.endpoint, userId, p256dh, auth, now, userId, body.endpoint, MAX_SUBSCRIPTIONS)
    .first();
  if (!saved) {
    return json(
      { error: `At most ${MAX_SUBSCRIPTIONS} push subscriptions`, limit: MAX_SUBSCRIPTIONS },
      409
    );
  }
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

export { canPush, MAX_SUBSCRIPTIONS, routes, subscriptionsResponse, toBase64Url };
