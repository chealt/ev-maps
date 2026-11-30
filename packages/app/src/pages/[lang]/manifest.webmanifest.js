// The web app manifest, one per language: /en/manifest.webmanifest, ...
// (src/lib/manifest.js).

import { languages } from "../../lib/pages.js";
import { manifest } from "../../lib/manifest.js";

const getStaticPaths = () => languages().map((lang) => ({ params: { lang } }));

const GET = ({ params }) =>
  new Response(JSON.stringify(manifest(params.lang)), {
    headers: { "content-type": "application/manifest+json" },
  });

export { GET, getStaticPaths };
