// Makes a VAPID key pair for Web Push (src/web-push.js), as the Worker's
// secrets want them: `bun scripts/vapid-keys.js`, then
// `bunx wrangler secret put VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
import { toBase64Url } from "../src/web-push.js";

const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
  "sign",
]);
const publicKey = await crypto.subtle.exportKey("raw", keys.publicKey);
const { d } = await crypto.subtle.exportKey("jwk", keys.privateKey);
console.log(`VAPID_PUBLIC_KEY=${toBase64Url(publicKey)}`);
console.log(`VAPID_PRIVATE_KEY=${d}`);
