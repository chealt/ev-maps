import { describe, expect, test } from "bun:test";
import { testD1 } from "./test-d1.js";
import {
  encryptPayload,
  fromBase64Url,
  sendPriceAlertPush,
  subscriptionsResponse,
  toBase64Url,
  vapidToken,
} from "./web-push.js";

const encoder = new TextEncoder();

const hmac = async (key, data) =>
  new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
      data
    )
  );
const hkdf = async (salt, ikm, info, length) =>
  (await hmac(await hmac(salt, ikm), new Uint8Array([...info, 1]))).slice(0, length);

// A browser's side: its keys, and decrypting what it's sent (RFC 8291).
const browser = async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const decrypt = async (body) => {
    const salt = body.slice(0, 16);
    const idLength = body[20];
    const serverPublic = body.slice(21, 21 + idLength);
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "ECDH",
          public: await crypto.subtle.importKey(
            "raw",
            serverPublic,
            { name: "ECDH", namedCurve: "P-256" },
            false,
            []
          ),
        },
        keys.privateKey,
        256
      )
    );
    const ikm = await hkdf(
      auth,
      shared,
      new Uint8Array([...encoder.encode("WebPush: info\0"), ...publicKey, ...serverPublic]),
      32
    );
    const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: nonce },
        await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]),
        body.slice(21 + idLength)
      )
    );
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  };
  return { p256dh: toBase64Url(publicKey), auth: toBase64Url(auth), decrypt };
};

const vapidKeys = async () => {
  const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  return {
    VAPID_PUBLIC_KEY: toBase64Url(await crypto.subtle.exportKey("raw", keys.publicKey)),
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", keys.privateKey)).d,
    verifyKey: keys.publicKey,
  };
};

const environment = async () => {
  const db = testD1("../migrations/0002_auth.sql", "../migrations/0017_push_subscriptions.sql");
  db.sqlite.exec(`INSERT INTO "user" VALUES ('u-ada', 'Ada', 'ada@example.com', 1, NULL, 0, 0)`);
  return { DB: db, ...(await vapidKeys()) };
};

const call = (env, method, body) =>
  subscriptionsResponse(
    new Request("https://ev.test/api/push-subscriptions", { method, body: JSON.stringify(body) }),
    env,
    "u-ada",
    1
  );

describe("encryptPayload", () => {
  test("encrypts what the browser decrypts", async () => {
    const device = await browser();
    const body = await encryptPayload(device, "Cheap now");
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(await device.decrypt(body)).toBe("Cheap now");
  });
});

describe("vapidToken", () => {
  test("signs a JWT for the push service", async () => {
    const env = await environment();
    const token = await vapidToken(env, "https://push.example", 1000 * 1000);
    const [header, claims, signature] = token.split(".");
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toEqual({
      aud: "https://push.example",
      exp: 1000 + 12 * 60 * 60,
      sub: "https://ev.chealt.com",
    });
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        env.verifyKey,
        fromBase64Url(signature),
        encoder.encode(`${header}.${claims}`)
      )
    ).toBe(true);
  });
});

describe("push subscriptions API", () => {
  test("stores and removes a subscription", async () => {
    const env = await environment();
    const device = await browser();
    const endpoint = "https://push.example/1";
    expect(
      (await call(env, "PUT", { endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }))
        .status
    ).toBe(200);
    expect(env.DB.sqlite.query("SELECT endpoint, user_id FROM push_subscriptions").all()).toEqual([
      { endpoint, user_id: "u-ada" },
    ]);
    await call(env, "DELETE", { endpoint });
    expect(env.DB.sqlite.query("SELECT * FROM push_subscriptions").all()).toEqual([]);
  });

  test("refuses invalid subscriptions", async () => {
    const env = await environment();
    expect((await call(env, "PUT", { endpoint: "http://push.example/1", keys: {} })).status).toBe(
      400
    );
    expect((await call(env, "PUT", { endpoint: "https://push.example/1", keys: {} })).status).toBe(
      400
    );
  });
});

describe("sendPriceAlertPush", () => {
  test("sends to the user's devices and drops the gone ones", async () => {
    const env = await environment();
    const device = await browser();
    for (const endpoint of ["https://push.example/1", "https://push.example/gone"]) {
      await call(env, "PUT", { endpoint, keys: { p256dh: device.p256dh, auth: device.auth } });
    }
    const requests = [];
    const fetcher = async (url, init) => {
      requests.push({ url, init });
      return new Response(null, { status: url.endsWith("gone") ? 410 : 201 });
    };
    const delivered = await sendPriceAlertPush(
      env,
      {
        userId: "u-ada",
        lang: "en",
        charger: "Rondo",
        price: "2.00 PLN/kWh",
        min: "2.00 PLN/kWh",
        url: "https://ev.chealt.com/en/",
      },
      fetcher
    );
    expect(delivered).toBe(true);
    expect(requests).toHaveLength(2);
    const { headers, body } = requests[0].init;
    expect(headers["content-encoding"]).toBe("aes128gcm");
    expect(headers.authorization).toStartWith("vapid t=");
    expect(JSON.parse(await device.decrypt(body))).toEqual({
      title: "Cheap charging now at Rondo",
      body: "Rondo is at 2.00 PLN/kWh now, close to its lowest price of the last 30 days (2.00 PLN/kWh).",
      url: "https://ev.chealt.com/en/",
    });
    expect(env.DB.sqlite.query("SELECT endpoint FROM push_subscriptions").all()).toEqual([
      { endpoint: "https://push.example/1" },
    ]);
  });

  test("sends nothing without VAPID keys", async () => {
    const env = { ...(await environment()), VAPID_PRIVATE_KEY: undefined };
    expect(await sendPriceAlertPush(env, { userId: "u-ada", lang: "en" }, () => {})).toBe(false);
  });
});
