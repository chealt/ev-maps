# buycoffee.to Profile Assets

The copy and images for the [buycoffee.to](https://buycoffee.to/chealt)
profile: what to fill in under _Complete profile_, and the files to upload.
See [Supporting EV Maps](../../features/support.md) for why the platform is
there and how the link is enabled.

## Profile Photo

Upload `profile-photo.png` (1024×1024, opaque and full-bleed): the bolt stays
inside the safe area, so both the site's square and its circle crop show it.

## Background Photo

Upload `background-photo.jpg` (1920×1080) first. If buycoffee.to asks for a
wider banner, use `background-photo-wide.jpg` (1920×640). If it crops the
cover in a way that cuts the text, `background-photo-plain.jpg` (1920×1080)
is the map alone with the logo in a corner.

The brand sits on the right, so the left side stays clear where the profile's
avatar and name sit. All three show Warsaw, where the audience is.

## Description

**Name or headline**, if the profile has a separate short field:

```text
EV Maps — mapa ładowarek EV
```

**The description** (Polish, about 700 characters):

```text
EV Maps to darmowa mapa stacji ładowania samochodów elektrycznych: ev.chealt.com

Znajdziesz na niej ładowarki w Polsce i na całym świecie, z mocą, złączami,
operatorem i ceną. Możesz filtrować po mocy i typie złącza, zaplanować trasę i
zobaczyć ładowarki po drodze, a po zalogowaniu zapisać ulubione i sprawdzić, ile
punktów jest teraz wolnych (Polska i Francja). Działa po polsku, angielsku i
węgiersku, bez reklam i bez opłat.

Dane pochodzą z Open Charge Map, OpenStreetMap oraz rejestrów EIPA i IRVE. Twoje
wsparcie pokrywa serwery i dostęp do danych mapowych — dzięki temu EV Maps może
zostać darmowe i bez reklam. Dziękuję!
```

**The short version**, if the field is limited to a few hundred characters:

```text
EV Maps to darmowa mapa ładowarek EV: ev.chealt.com. Moc, złącza, ceny i
dostępność na żywo, filtry, planowanie trasy z ładowarkami po drodze, ulubione.
Po polsku, angielsku i węgiersku, bez reklam. Twoje wsparcie pokrywa serwery i
dane mapowe — dziękuję!
```

**In English**, if the profile allows a second language:

```text
EV Maps is a free map of EV charging stations: ev.chealt.com

Chargers in Poland and worldwide, with power, connectors, operator and cost.
Filter by power and connector, plan a route and see the chargers along it, and
once signed in save favorites and check how many points are free right now
(Poland and France). In Polish, English and Hungarian, with no ads and no fees.

Data comes from Open Charge Map, OpenStreetMap and the EIPA and IRVE registers.
Your support pays for the servers and the map data, which is what keeps EV Maps
free and ad-free. Thank you!
```

**Links**, if the profile has a links or social section:

```text
Strona: https://ev.chealt.com
GitHub: https://github.com/chealt/ev-maps
```

## Regenerating the Images

`generate.js` renders all four with Playwright's Chromium, from the app's
`public/favicon.svg` and live OpenStreetMap tiles. Run it from the repository
root, and edit it to change the map, the wording or the layout:

```sh
bun docs/assets/buycoffee-to/generate.js
```

It needs the app's dependencies installed (`bun install`), and the network
for the map tiles and the font.
