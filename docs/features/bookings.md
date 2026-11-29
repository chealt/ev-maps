# Charger bookings (proof of concept)

A proof of concept for booking a charger ahead of arrival (#461). For now
it's only the Worker's API (`packages/worker/src/bookings.js`), and only
for admins, the chealt org's users (`route.admin` in `src/guard.js`).

## Slots

Slots are whole hours. There's no real operator behind them: a fake one
takes a quarter of each charger's slots, the same ones on every request (a
hash of the charger and the slot's start). The API lists the next 24 slots
from the first one a booking may take.

## Rules

- **An hour ahead:** a booking starts at least an hour from now, on the
  hour, within the listed day.
- **No double booking:** `bookings` (migration `0014_bookings.sql`) has a
  unique index on a charger's live slots (`status != 'cancelled'`), and a
  booking is a conditional insert (`ON CONFLICT … DO NOTHING`), so of two
  requests at once only one wins; the other gets a 409. Since slots are
  whole hours, overlapping bookings are ones with the same start.
- **Status:** a booking is `pending` until it's paid (`paid`, for the
  payments to come) or `cancelled`. A cancelled slot can be booked again.

## Routes

- `GET /api/bookings`: the user's bookings, soonest first
- `GET /api/bookings/slots?chargerId=ocm:123`: `{ chargerId, slots: [{
  start, end, available }] }`, times in milliseconds since the epoch
- `POST /api/bookings` with `{ chargerId, start }`: 201 with the booking;
  400 for a slot that's too soon, not on the hour or too far ahead; 404 for
  an unknown charger; 409 when the slot is taken
- `DELETE /api/bookings/{id}`: cancels one of the user's own bookings (404
  for anyone else's, or one already cancelled)
