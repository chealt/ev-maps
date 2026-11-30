# Price history

Chargers' prices are stored hourly where a source publishes live prices
(EIPA, in Poland) (`packages/worker/src/charger-prices.js`, #463). The first
live status refresh of each hour (`src/live-status.js`) reuses its download:
each charger's cheapest price per kWh is compared with its latest
(`charger_price_latest`), and only the changes go into `charger_prices`
(a row is the price from that hour until the next row; null while the source
publishes none), so an hour is a few writes. `charger_price_runs` says when
each source was last gathered: a charger's history runs until then. Changes
older than 90 days are deleted in the 03:00 UTC run, but never a charger's
latest, which is still its price.

## Charger details

Signed in, as live availability, the charger details ask
`GET /api/chargers/prices?ids=eipa:1` for the charger's last 30 days
(`components/google-map/price-history.js`). The Worker expands the changes
to one price per hour and works out the pattern: the usual (average) price,
the lowest and highest, and, after at least 72 hours with a price, the
average of each hour of the day and day of the week in the source's time
zone (Europe/Warsaw). An hour or day 10% or more from the usual is much
cheaper or pricier. The **Price history** section shows it mostly as
pictures, green where it's much cheaper and red where it's much pricier:
the price now, big, with a pill of how far it is from the usual; the 30
days' lowest-to-highest range as a gauge with the usual price and the price
now on it; the cheaper and pricier hours as chips; a dot per day of the
week; and a bar per hour of the day, the hour now marked. Screen readers
get the same as sentences. Chargers without a history (other sources, or
none yet) don't show it.

## Cheap Price Alerts

Below the history, **Notify me when it's cheap** (`price-alert.js`, #474)
is a switch: the user is emailed (Resend, `sendPriceAlertEmail` in
`packages/worker/src/email.js`) when the charger's price is close to its
lowest of the last 30 days, within 10% of the range above it; a steady
price never alerts. While the price is already cheap the switch is hidden,
unless the alert is on. `packages/worker/src/price-alerts.js` keeps the alerts
(`price_alerts`) behind `GET /api/price-alerts` and
`PUT`/`DELETE /api/price-alerts/{id}`, and checks them each hour once the
prices are gathered. Each alert sends at most once a UTC day. A user may
have 1 alert and get 1 notification a day, or 10 of each with an active
monthly sponsorship; at the limit, the switch is disabled and says so.

**Notify by** picks the channel, email or **Push notification** (#479, Web
Push); it shows only where the browser has push and the Worker has its VAPID
keys (`GET /api/price-alerts`'s `pushKey`), and the last choice is kept on the
device. A charger's alert has one channel: changing it while the alert is on
moves the alert. Choosing push asks for the notification permission (if it's
blocked, the switch says so), subscribes the service worker's registration and
sends the subscription to `PUT /api/push-subscriptions`
(`packages/worker/src/web-push.js`, the `push_subscriptions` table, one row a
device). The Worker pushes the alert, encrypted (RFC 8291) and signed with VAPID
(RFC 8292), to every device of the user; `public/sw.js` shows it and opens the
map on a click. A subscription the push service says is gone is removed, and
turning the last push alert off removes the user's subscriptions. A push alert
no device got isn't counted and is tried again the next hour.

**SMS** (#480, `packages/worker/src/sms.js`) shows where the Worker has Twilio
(`GET /api/price-alerts`'s `sms`). The first SMS alert asks for the phone
number: `PUT /api/phone` texts a code (Twilio Verify), and `POST /api/phone`
with the code keeps the number (the `user_phones` table, one a user;
`GET /api/price-alerts`'s `phone`), then sets the alert. `DELETE /api/phone`
removes the number and the user's SMS alerts. The Worker texts the alert
through Twilio's Messages API; a text Twilio didn't take isn't counted and is
tried again the next hour.

**WhatsApp** (#481, `packages/worker/src/whatsapp.js`) shows where the Worker
has Twilio's WhatsApp sender (`GET /api/price-alerts`'s `whatsapp`). It uses
the same confirmed phone number as SMS: a number confirmed for one serves the
other, and the first WhatsApp alert without one asks for it the same way. The
Worker sends the alert through Twilio's Messages API on WhatsApp. Signal
follows (#482).

## Currency

The account menu's **Currency** (`components/currency-picker`,
`lib/currency.js`, #466) shows prices in the user's currency: each charger's
own by default, or one of a few European currencies and the US dollar, kept
on the device and, signed in, in the account (the `currency` settings
section). The price history is converted with
`GET /api/exchange-rates`: as many of each currency as one US dollar buys,
from [Open Exchange Rates](https://openexchangerates.org), refreshed daily at
04:00 UTC, and at once while none are stored
(`packages/worker/src/exchange-rates.js`, the `OPEN_EXCHANGE_RATES_APP_ID`
secret; without it nothing is fetched and prices stay in their own
currency). Changing the currency re-renders an open charger's history.

## Admin

`/{lang}/admin/prices/` (Insights), rendered on the server with
`GET /api/admin/prices`: how many chargers have a price, how many changed in
the last day, when prices were last gathered, and the latest 50 changes. A
charger's ID (`?charger=eipa:1`, or a change's link) shows its last 30 days:
its usual, lowest, highest and current price, its averages by hour and by
day (much cheaper green, much pricier red), and its changes.
