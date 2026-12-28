import { defineConfig } from "cf/config";

// The app is built for Cloudflare's Workers runtime, but deployed as part of
// the ev-maps Worker (packages/worker), which serves its assets and imports
// its server build. This file only supplies the settings @astrojs/cloudflare
// requires for the build.
export default defineConfig({
  worker: {
    name: "ev-maps-app",
    compatibilityDate: "2026-11-09",
  },
});
