// Renders the images for the buycoffee.to profile (buycoffee.to/chealt) from
// the app's own logo and a live OpenStreetMap map:
//   bun docs/assets/buycoffee-to/generate.js
// - profile-photo.png: 1024×1024, opaque and full-bleed, so the site's square
//   or circle crop both show the bolt inside the safe area
// - background-photo.jpg: 1920×1080, the map with the brand on the right, so
//   the left side stays clear where the profile's avatar and name sit
// - background-photo-wide.jpg: 1920×640, for a wide banner
// - background-photo-plain.jpg: 1920×1080, the map alone, in case the site
//   crops the cover in a way that cuts the text
//
// The copy for the profile is in README.md next to this file.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const HERE = new URL("./", import.meta.url);
const APP = new URL("../../../packages/app/", HERE);
const svg = await readFile(new URL("public/favicon.svg", APP), "utf8");

// Inter, the app's font, when its file is installed (as it is after a
// `bun install`); otherwise the page falls back to the system's sans-serif.
const fontFile = new URL(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  APP
);
const fontCss = existsSync(fontFile)
  ? `@font-face{font-family:Inter;src:url("${fontFile.href}") format("woff2");
     font-weight:100 900}`
  : "";

// The logo at a given size; without its rounded corners when the image has to
// fill its frame (a background photo or the profile photo).
const icon = (size, rounded) => {
  const sized = svg.replace("<svg ", `<svg width="${size}" height="${size}" `);
  return rounded ? sized : sized.replace(/ rx="[^"]*"/, "");
};

// Warsaw, where buycoffee.to's audience is.
const MAP =
  "https://www.openstreetmap.org/export/embed.html?bbox=20.85%2C52.13%2C21.20%2C52.34&layer=mapnik";

const browser = await chromium.launch();
try {
  // The profile photo.
  {
    const page = await browser.newPage({
      viewport: { width: 1024, height: 1024 },
    });
    await page.setContent(`<body style="margin:0">${icon(1024, false)}</body>`);
    await page.screenshot({ path: new URL("profile-photo.png", HERE).pathname });
    await page.close();
    console.log("profile-photo.png 1024×1024");
  }

  // The background photos: the map, the brand on the right.
  const cover = async (file, width, height, opts) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<!doctype html><html><head><style>
      ${fontCss}
      html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;
        font-family:Inter,system-ui,sans-serif}
      .map{position:absolute;inset:0;border:0;width:${width + 400}px;
        height:${height + 300}px;left:-200px;top:-150px}
      .shade{position:absolute;inset:0;background:linear-gradient(270deg,
        rgba(4,120,87,.97) 0%,rgba(5,150,105,.93) 26%,rgba(6,148,120,.55) 48%,
        rgba(6,148,120,0) 66%)}
      .brand{position:absolute;right:${opts.pad}px;top:50%;
        transform:translateY(-50%);display:flex;flex-direction:column;
        align-items:flex-start;gap:${opts.gap}px;color:#fff;
        max-width:${opts.textWidth}px}
      .row{display:flex;align-items:center;gap:${opts.gap}px}
      .name{font-weight:750;font-size:${opts.nameSize}px;line-height:1;
        letter-spacing:-.035em}
      .tag{font-weight:500;font-size:${opts.tagSize}px;line-height:1.25;
        letter-spacing:-.01em;opacity:.97}
      .url{font-weight:600;font-size:${opts.urlSize}px;line-height:1;
        letter-spacing:-.01em;opacity:.8}
    </style></head><body>
      <iframe class="map" src="${MAP}" scrolling="no"></iframe>
      <div class="shade"></div>
      <div class="brand">
        <div class="row">${icon(opts.logo, true)}<span class="name">EV Maps</span></div>
        <div class="tag">${opts.tagline}</div>
        <div class="url">ev.chealt.com</div>
      </div>
    </body></html>`);
    await page.waitForTimeout(6000);
    await page.screenshot({
      path: new URL(file, HERE).pathname,
      type: "jpeg",
      quality: 88,
    });
    await page.close();
    console.log(`${file} ${width}×${height}`);
  };

  await cover("background-photo.jpg", 1920, 1080, {
    pad: 150,
    gap: 40,
    textWidth: 820,
    logo: 150,
    nameSize: 110,
    tagSize: 44,
    urlSize: 36,
    tagline: "Znajdź ładowarki do samochodów<br>elektrycznych na mapie",
  });

  await cover("background-photo-wide.jpg", 1920, 640, {
    pad: 120,
    gap: 28,
    textWidth: 900,
    logo: 110,
    nameSize: 78,
    tagSize: 34,
    urlSize: 28,
    tagline: "Ładowarki EV na mapie — w Polsce i na świecie",
  });

  // The map alone, with the logo in a corner.
  {
    const page = await browser.newPage({
      viewport: { width: 1920, height: 1080 },
    });
    await page.setContent(`<!doctype html><html><head><style>
      ${fontCss}
      html,body{margin:0;width:1920px;height:1080px;overflow:hidden;
        font-family:Inter,system-ui,sans-serif}
      .map{position:absolute;inset:0;border:0;width:2320px;height:1380px;
        left:-200px;top:-150px}
      .pill{position:absolute;left:64px;bottom:64px;display:flex;
        align-items:center;gap:20px;background:rgba(255,255,255,.94);
        border-radius:32px;padding:20px 32px 20px 20px;color:#0f172a;
        font-weight:750;font-size:44px;letter-spacing:-.03em;
        box-shadow:0 12px 40px rgba(15,23,42,.22)}
    </style></head><body>
      <iframe class="map" src="${MAP}" scrolling="no"></iframe>
      <div class="pill">${icon(76, true)}EV Maps</div>
    </body></html>`);
    await page.waitForTimeout(6000);
    await page.screenshot({
      path: new URL("background-photo-plain.jpg", HERE).pathname,
      type: "jpeg",
      quality: 88,
    });
    await page.close();
    console.log("background-photo-plain.jpg 1920×1080");
  }
} finally {
  await browser.close();
}
