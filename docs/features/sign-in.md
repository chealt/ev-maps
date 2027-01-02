# Sign-in

The box in the top-right corner shows the app's name (the
page's `<h1>`, visible for Google's OAuth verification) and the avatar;
clicking anywhere on it opens the account menu, with
the sign-in options, the theme and the language (signed in: the profile and
Sign out). Signing in goes through the Worker's
[Better Auth](https://www.better-auth.com) (`/api/auth/*`): the provider's
OAuth page, then back to the same page with an httpOnly session cookie. Or
an emailed link (Better Auth's magic link, sent with Resend), which verifies
the address and creates the account the first time; signed in, the menu
offers to add a passkey (WebAuthn, `@better-auth/passkey`), and "Sign in
with a passkey" works from then on. Only users with a verified email count
as signed in for the API (`userIdOf` in `src/auth.js`).
Users, accounts and sessions are in D1, and the page reads the session from
`/api/auth/get-session` on every load. Better Auth adds a session row per
sign-in and a sign-in-state row per sign-in attempt, and doesn't delete the
expired ones: the Worker's `*/15` cron does (`deleteExpiredAuth` in
`packages/worker/src/auth.js`), so an account signing in again and again
can't grow the database without bound. Live sessions stay, so nobody is
signed out.

An account may keep at most 20 passkeys, each named with at most 100
characters: the registration and rename endpoints are signed in but otherwise
uncapped, and each passkey is a row in D1, so the Worker refuses more. A
database trigger on `passkey` enforces the same cap when concurrent
registrations pass the Worker's check before either inserts.

The sign-in endpoints also bound what they store in D1: an auth request body
is at most 16 KB, a verification row's value at most 8 KB, a user's name at
most 200 characters and image at most 2,048, and a session's User-Agent at
most 300 characters and IP address at most 100. Better Auth's own schemas put
no maximum on these strings, so without the bounds a public sign-in request
could store multi-megabyte rows in the main database.
