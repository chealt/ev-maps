// Sign-in with Better Auth (https://www.better-auth.com): OAuth with each
// provider, an emailed sign-in link (which verifies the address), and
// passkeys a signed-in user adds; users and sessions in D1
// (migrations/0002_auth.sql, 0007_passkeys.sql). The session is an httpOnly
// cookie, so signing in survives a reload. Its API is /api/auth/*, e.g.
// /api/auth/get-session.

import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { EVERY_15_MINUTES } from "@ev-maps/admin/crons.js";
import { appleClientSecret, hasAppleCredentials } from "./apple-client-secret.js";
import { countEvent } from "./admin-area.js";
import { isBodyTooLarge } from "./request-body.js";

const AUTH_PATH = "/api/auth";
// Which providers have credentials, so the page only offers those.
const PROVIDERS_PATH = "/api/sign-in-providers";
// Apple sends the user back with a form POST from its own site. Better Auth
// turns it into a GET on the same callback (so the state cookie is sent), and
// its Apple guide asks to trust this origin.
const APPLE_ORIGIN = "https://appleid.apple.com";
// Instances are recreated daily, which also signs a new Apple client secret.
const INSTANCE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SIGN_IN_LINK_SECONDS = 15 * 60;
// A passkey's name, and how many an account may keep: the registration and
// rename endpoints are signed in but otherwise uncapped, and each passkey is
// a row in D1 (migrations/0007_passkeys.sql).
const MAX_PASSKEY_NAME = 100;
const MAX_PASSKEYS = 20;
const PASSKEY_REGISTRATION_PATH = `${AUTH_PATH}/passkey/verify-registration`;
const PASSKEY_UPDATE_PATH = `${AUTH_PATH}/passkey/update-passkey`;
// Better Auth stores the fields of its sign-in requests in the main database:
// OAuth state (including callback URLs and additional data) and magic-link
// details in `verification`, users in `user`, and the request's User-Agent and
// IP address in `session`. Its schemas put no maximum on those strings, so a
// public sign-in POST could otherwise store a multi-megabyte row, and a
// signed-in request could store a huge name or image. Bound the request body
// and what reaches the tables.
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const MAX_VERIFICATION_VALUE = 8 * 1024;
const MAX_VERIFICATION_IDENTIFIER = 512;
const MAX_EMAIL = 254;
const MAX_USER_NAME = 200;
const MAX_USER_IMAGE = 2048;
const MAX_USER_AGENT = 300;
const MAX_IP_ADDRESS = 100;

const clip = (value, max) => (typeof value === "string" ? value.slice(0, max) : value);

// Only providers with credentials are offered; see docs/DEPLOYMENT.md. A
// user who signs in with another provider later, with the same verified
// email, gets the same account (Better Auth's implicit account linking).
const socialProviders = (env, { appleSecret } = {}) => ({
  ...(env.GOOGLE_CLIENT_ID &&
    env.GOOGLE_CLIENT_SECRET && {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // Always let the user choose the Google account, instead of Google
        // picking the one the browser last used.
        prompt: "select_account",
      },
    }),
  // A GitHub App, not an OAuth App: only a GitHub App takes several callback
  // URLs (production, the shared preview and localhost).
  ...(env.GITHUB_CLIENT_ID &&
    env.GITHUB_CLIENT_SECRET && {
      github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    }),
  // An app registration in Microsoft Entra ID; the "common" tenant takes both
  // personal and work or school accounts.
  ...(env.MICROSOFT_CLIENT_ID &&
    env.MICROSOFT_CLIENT_SECRET && {
      microsoft: {
        clientId: env.MICROSOFT_CLIENT_ID,
        clientSecret: env.MICROSOFT_CLIENT_SECRET,
        tenantId: "common",
        prompt: "select_account",
      },
    }),
  // A Services ID, signed in with a JWT the Worker signs (apple-client-secret.js).
  ...(appleSecret && { apple: { clientId: env.APPLE_CLIENT_ID, clientSecret: appleSecret } }),
});

// A broken Apple key shouldn't stop the other providers: without a secret,
// Apple is left out.
const appleSecretFor = async (env) => {
  if (!hasAppleCredentials(env)) {
    return undefined;
  }
  try {
    return await appleClientSecret(env);
  } catch (error) {
    console.error("Sign in with Apple is off: could not sign its client secret:", error);
    return undefined;
  }
};

// The Better Auth instance, and the providers it can sign in with.
const createAuth = async (env, baseURL) => {
  const appleSecret = await appleSecretFor(env);
  const providers = socialProviders(env, { appleSecret });
  const { hostname, origin } = new URL(baseURL);
  const auth = betterAuth({
    baseURL,
    basePath: AUTH_PATH,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    socialProviders: providers,
    trustedOrigins: appleSecret ? [APPLE_ORIGIN] : [],
    telemetry: { enabled: false },
    plugins: [
      // New users are created by their first link: no account without a
      // verified email.
      magicLink({
        expiresIn: SIGN_IN_LINK_SECONDS,
        sendMagicLink: async ({ email, url }) => {
          if (env.EMAIL) {
            await env.EMAIL.sendSignInLink({ email, url });
          } else {
            console.log(`Sign-in link for ${email}: ${url}`);
          }
        },
      }),
      // Only for signed-in users (the plugin's default), so every passkey
      // belongs to a verified email. Each deployment's own host.
      passkey({ rpID: hostname, rpName: "EV Maps", origin }),
    ],
    // Usage stats (how many sign up and sign in: counts only), and bounds on
    // what Better Auth writes to the auth tables.
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (typeof user.email === "string" && user.email.length > MAX_EMAIL) {
              return false;
            }
            return {
              data: {
                ...user,
                name: clip(user.name, MAX_USER_NAME),
                image: clip(user.image, MAX_USER_IMAGE),
              },
            };
          },
          after: () => countEvent(env, "sign_up"),
        },
        update: {
          before: async (user) => ({
            data: {
              ...user,
              ...(typeof user.name === "string" ? { name: clip(user.name, MAX_USER_NAME) } : {}),
              ...(typeof user.image === "string"
                ? { image: clip(user.image, MAX_USER_IMAGE) }
                : {}),
            },
          }),
        },
      },
      session: {
        create: {
          before: async (session) => ({
            data: {
              ...session,
              userAgent: clip(session.userAgent, MAX_USER_AGENT),
              ipAddress: clip(session.ipAddress, MAX_IP_ADDRESS),
            },
          }),
          after: () => countEvent(env, "sign_in"),
        },
      },
      verification: {
        create: {
          before: async (verification) => {
            if (
              (typeof verification.value === "string" &&
                verification.value.length > MAX_VERIFICATION_VALUE) ||
              (typeof verification.identifier === "string" &&
                verification.identifier.length > MAX_VERIFICATION_IDENTIFIER)
            ) {
              return false;
            }
          },
        },
      },
    },
    // The session, signed, in a cookie for 5 minutes: checking who's signed
    // in (e.g. for every status request) doesn't need the database then.
    // freshAge 0: no "fresh session" requirement for sensitive calls (e.g.
    // adding a passkey): a valid session is enough — signing in here is the
    // email link or a passkey, so an age limit only locked out users whose
    // session was over a day old.
    session: { freshAge: 0, cookieCache: { enabled: true, maxAge: 5 * 60 } },
  });
  // Passkeys always; email where it can be sent (or locally, where the link
  // is logged).
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const hasEmail = Boolean(env.EMAIL && (await env.EMAIL.canSendEmail()));
  const methods = [...Object.keys(providers), "passkey", ...(hasEmail || isLocal ? ["email"] : [])];
  return { auth, providers: methods };
};

// Better Auth needs the site's URL for the OAuth callbacks and its origin
// checks. Every deployment has its own (production, previews, local), so it's
// the request's, unless BETTER_AUTH_URL sets it, e.g. behind the dev
// server's proxy. One instance per URL, reused for a day.
const instances = new Map();

const authFor = (env, request) => {
  const baseURL = env.BETTER_AUTH_URL || new URL(request.url).origin;
  const cached = instances.get(baseURL);
  if (!cached || Date.now() - cached.createdAt > INSTANCE_MAX_AGE_MS) {
    instances.set(baseURL, { auth: createAuth(env, baseURL), createdAt: Date.now() });
  }
  return instances.get(baseURL).auth;
};

const isAuthPath = (pathname) =>
  pathname === PROVIDERS_PATH || pathname.startsWith(`${AUTH_PATH}/`);

const providersResponse = (providers) =>
  new Response(JSON.stringify({ providers }), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });

const errorResponse = (status, error, extra = {}) =>
  new Response(JSON.stringify({ error, ...extra }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// The passkey request's body as far as the name is concerned. Better Auth
// parses JSON and form bodies (urlencoded and multipart), so a form-encoded
// request must be checked too; reading only JSON would let a client send an
// oversized name as a form. For forms, the last `name` field wins, as in
// Better Auth's parser.
const passkeyBodyOf = async (request) => {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data")
  ) {
    const form = await request.clone().formData();
    let name;
    let hasName = false;
    form.forEach((value, key) => {
      if (key === "name") {
        name = value;
        hasName = true;
      }
    });
    return hasName ? { name } : {};
  }
  return JSON.parse(await request.clone().text());
};

// Better Auth takes the passkey's name as it comes (verify-registration and
// update-passkey) and lets an account add any number of passkeys; both
// endpoints are only signed in. Without a limit, a signed-in client could
// keep adding rows with a name of almost any size to the main database. The
// database trigger of migrations/0021_passkey_limit.sql makes the cap hold
// when concurrent registrations pass this check before either inserts.
// `auth` is the request's Better Auth instance.
const passkeyRefused = async (request, env, auth) => {
  const pathname = new URL(request.url).pathname;
  const registering = pathname === PASSKEY_REGISTRATION_PATH;
  if ((!registering && pathname !== PASSKEY_UPDATE_PATH) || request.method !== "POST") {
    return null;
  }
  let body;
  try {
    body = await passkeyBodyOf(request);
  } catch {
    // Not a body Better Auth can parse either: Better Auth's parser answers it.
    return null;
  }
  if (
    body?.name !== undefined &&
    (typeof body.name !== "string" || body.name.trim().length > MAX_PASSKEY_NAME)
  ) {
    return errorResponse(400, `A passkey name must be at most ${MAX_PASSKEY_NAME} characters`);
  }
  if (!registering || !env.DB) {
    return null;
  }
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  const userId = session?.user?.id;
  if (!userId) {
    return null;
  }
  const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM "passkey" WHERE "userId" = ?')
    .bind(userId)
    .first();
  return (row?.count ?? 0) >= MAX_PASSKEYS
    ? errorResponse(409, `At most ${MAX_PASSKEYS} passkeys per account`, { limit: MAX_PASSKEYS })
    : null;
};

const handleAuth = async (request, env) => {
  const { auth, providers } = await authFor(env, request);
  if (new URL(request.url).pathname === PROVIDERS_PATH) {
    return providersResponse(providers);
  }
  if (await isBodyTooLarge(request, MAX_AUTH_BODY_BYTES)) {
    return errorResponse(413, "Request body too large");
  }
  return (await passkeyRefused(request, env, auth)) ?? auth.handler(request);
};

// The signed-in user, { id, email }, or null: only users with a verified
// email count as signed in for the rest of the API.
const userOf = async (request, env) => {
  const { auth } = await authFor(env, request);
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  const user = session?.user;
  return user?.emailVerified ? { id: user.id, email: user.email } : null;
};

// Better Auth stores a session row for every sign-in and a verification row
// for every sign-in attempt (the emailed link's token, an OAuth flow's
// state), and it never deletes the expired ones: it filters expired sessions
// out of its answers, and deletes expired verifications only when one is
// looked up. So the main database would keep every session any account ever
// made: signing in again is limited only by AUTH_LIMITER (60 requests a
// minute), and a passkey sign-in is two of them. The */15 cron deletes what
// has expired; a live session stays, so nobody is signed out.
const deleteExpiredAuth = async (db, now = Date.now()) => {
  if (!db) {
    return;
  }
  // Better Auth stores these dates as ISO strings (its SQLite adapter stores
  // no Date objects), so a text comparison orders them as times.
  const expiry = new Date(now).toISOString();
  await db.batch([
    db.prepare('DELETE FROM "session" WHERE "expiresAt" < ?').bind(expiry),
    db.prepare('DELETE FROM "verification" WHERE "expiresAt" < ?').bind(expiry),
  ]);
};

const jobs = [
  {
    name: "delete expired auth",
    cron: EVERY_15_MINUTES,
    run: (env) => deleteExpiredAuth(env.DB),
  },
];

// Sign-in (src/auth.js): sending a sign-in email is limited much more than
// the rest.
const routes = [
  {
    name: "email",
    limiter: "EMAIL_LIMITER",
    signedIn: false,
    matches: (request, url) =>
      request.method === "POST" && url.pathname === "/api/auth/sign-in/magic-link",
    handle: ({ request, env }) => handleAuth(request, env),
  },
  {
    name: "auth",
    limiter: "AUTH_LIMITER",
    signedIn: false,
    matches: (request, url) => isAuthPath(url.pathname),
    handle: ({ request, env }) => handleAuth(request, env),
  },
];

export {
  MAX_AUTH_BODY_BYTES,
  MAX_PASSKEYS,
  MAX_PASSKEY_NAME,
  MAX_USER_AGENT,
  MAX_USER_IMAGE,
  MAX_USER_NAME,
  MAX_VERIFICATION_VALUE,
  createAuth,
  deleteExpiredAuth,
  handleAuth,
  isAuthPath,
  jobs,
  passkeyRefused,
  routes,
  userOf,
};
