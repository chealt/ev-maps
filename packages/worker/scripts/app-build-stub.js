// Bundling the Worker needs the app's build (packages/app/.cloudflare/output):
// its static files (workers/default/assets) and its server-rendered pages
// (workers/default/bundle/entry.mjs, imported by src/app-server.js). Where the
// app isn't built, e.g. the Worker's own CI checks or `bun run dev` before a
// build, this stands in for it: the static folder exists, and the server
// answers 503. A real build replaces both.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

const APP_OUTPUT = new URL("../../app/.cloudflare/output/v1/workers/default/", import.meta.url);
const SERVER_ENTRY = new URL("bundle/entry.mjs", APP_OUTPUT);

mkdirSync(new URL("assets/", APP_OUTPUT), { recursive: true });
if (!existsSync(SERVER_ENTRY)) {
  mkdirSync(new URL("bundle/", APP_OUTPUT), { recursive: true });
  writeFileSync(
    SERVER_ENTRY,
    `// A stand-in for the app's server (packages/worker/scripts/app-build-stub.js).
export default {
  fetch: () => new Response("The app isn't built: run bun run build.", { status: 503 }),
};
`
  );
  console.log("No app build: using a stand-in for its server.");
}
