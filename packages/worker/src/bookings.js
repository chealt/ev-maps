// Charger bookings, a proof of concept (#461, #468): only for admins (the
// chealt org's users) while it's tried out. Slots are whole hours from fake
// data, without a real operator behind them; a booking starts at least an
// hour from now ("book an hour before arrival"), and a charger's slot has
// at most one live booking, enforced by the database (migrations/
// 0014_bookings.sql), so two requests at once can't both win.
//
// - GET /api/bookings: the user's bookings, soonest first
// - GET /api/bookings/slots?chargerId=…: the charger's next slots, each
//   { start, end, available }
// - POST /api/bookings: books a slot, with { chargerId, start }; 409 when
//   it's taken
// - DELETE /api/bookings/{id}: cancels one of the user's bookings

const BOOKINGS_PATH = "/api/bookings";
const SLOTS_PATH = "/api/bookings/slots";
const BOOKING_PATH = /^\/api\/bookings\/(\d+)$/;
const HOUR = 60 * 60 * 1000;
// How far ahead a booking may start: the shortest, and the slots listed.
const MIN_LEAD = HOUR;
const SLOTS_AHEAD = 24;
const MAX_BODY_BYTES = 4 * 1024;
const CHARGER_ID = /^[a-z]+:[\w.:-]{1,120}$/i;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });

const isBookingsPath = (pathname) =>
  pathname === BOOKINGS_PATH || pathname === SLOTS_PATH || BOOKING_PATH.test(pathname);

// The fake operator: a quarter of a charger's slots are taken by others,
// the same ones on every request (a hash of the charger and the slot).
const takenByOperator = (chargerId, start) => {
  let hash = 0;
  for (const char of `${chargerId}@${start}`) {
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  }
  return (hash >>> 0) % 4 === 0;
};

// The first slot a booking may take: the next whole hour at least MIN_LEAD
// from now.
const firstBookableSlot = (now) => Math.ceil((now + MIN_LEAD) / HOUR) * HOUR;

// Why a slot can't be booked, or null if it may be (apart from other
// bookings, which the database refuses).
const slotProblem = (chargerId, start, now) => {
  if (!Number.isSafeInteger(start) || start % HOUR !== 0) {
    return "A slot starts on the hour";
  }
  if (start < now + MIN_LEAD) {
    return "Book at least an hour before arrival";
  }
  if (start >= firstBookableSlot(now) + SLOTS_AHEAD * HOUR) {
    return "Too far ahead";
  }
  return takenByOperator(chargerId, start) ? "Slot taken" : null;
};

const chargerExists = async (db, chargerId) => {
  const colon = chargerId.indexOf(":");
  return Boolean(
    await db
      .prepare("SELECT 1 AS found FROM chargers WHERE source = ? AND source_id = ?")
      .bind(chargerId.slice(0, colon), chargerId.slice(colon + 1))
      .first()
  );
};

const listSlots = async (db, chargerId, now) => {
  const first = firstBookableSlot(now);
  const { results } = await db
    .prepare(
      `SELECT slot_start FROM bookings
       WHERE charger_id = ? AND status != 'cancelled' AND slot_start >= ? AND slot_start < ?`
    )
    .bind(chargerId, first, first + SLOTS_AHEAD * HOUR)
    .all();
  const booked = new Set(results.map((row) => row.slot_start));
  return Array.from({ length: SLOTS_AHEAD }, (_, index) => {
    const start = first + index * HOUR;
    return {
      start,
      end: start + HOUR,
      available: !booked.has(start) && !takenByOperator(chargerId, start),
    };
  });
};

const toBooking = (row) => ({
  id: row.id,
  chargerId: row.charger_id,
  start: row.slot_start,
  end: row.slot_end,
  status: row.status,
});

const listBookings = async (db, userId) => {
  const { results } = await db
    .prepare(
      `SELECT id, charger_id, slot_start, slot_end, status FROM bookings
       WHERE user_id = ? ORDER BY slot_start, id`
    )
    .bind(userId)
    .all();
  return results.map(toBooking);
};

const createBooking = async (request, db, userId, now) => {
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return json({ error: "Too large" }, 413);
  }
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ error: "Not JSON" }, 400);
  }
  const { chargerId, start } = payload ?? {};
  if (typeof chargerId !== "string" || !CHARGER_ID.test(chargerId)) {
    return json({ error: "Invalid charger ID" }, 400);
  }
  const problem = slotProblem(chargerId, start, now);
  if (problem) {
    return json({ error: problem }, problem === "Slot taken" ? 409 : 400);
  }
  if (!(await chargerExists(db, chargerId))) {
    return json({ error: "Charger not found" }, 404);
  }
  // The unique index on live slots decides between concurrent requests.
  const row = await db
    .prepare(
      `INSERT INTO bookings (charger_id, user_id, slot_start, slot_end, status, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?)
       ON CONFLICT (charger_id, slot_start) WHERE status != 'cancelled' DO NOTHING
       RETURNING id, charger_id, slot_start, slot_end, status`
    )
    .bind(chargerId, userId, start, start + HOUR, now)
    .first();
  return row ? json(toBooking(row), 201) : json({ error: "Slot taken" }, 409);
};

const cancelBooking = async (db, userId, id, now) => {
  const row = await db
    .prepare(
      `UPDATE bookings SET status = 'cancelled', cancelled_at = ?
       WHERE id = ? AND user_id = ? AND status != 'cancelled'
       RETURNING id, charger_id, slot_start, slot_end, status`
    )
    .bind(now, id, userId)
    .first();
  return row ? json(toBooking(row)) : json({ error: "Not found" }, 404);
};

const bookingsResponse = async (request, env, userId, now = Date.now()) => {
  const url = new URL(request.url);
  const { method } = request;
  if (url.pathname === SLOTS_PATH) {
    if (method !== "GET") {
      return json({ error: "Method not allowed" }, 405);
    }
    const chargerId = url.searchParams.get("chargerId") ?? "";
    return CHARGER_ID.test(chargerId)
      ? json({ chargerId, slots: await listSlots(env.DB, chargerId, now) })
      : json({ error: "Invalid charger ID" }, 400);
  }
  if (url.pathname === BOOKINGS_PATH) {
    if (method === "GET") {
      return json({ bookings: await listBookings(env.DB, userId) });
    }
    return method === "POST"
      ? createBooking(request, env.DB, userId, now)
      : json({ error: "Method not allowed" }, 405);
  }
  const id = Number(url.pathname.match(BOOKING_PATH)[1]);
  return method === "DELETE"
    ? cancelBooking(env.DB, userId, id, now)
    : json({ error: "Method not allowed" }, 405);
};

const routes = [
  {
    name: "bookings",
    limiter: "ADMIN_LIMITER",
    signedIn: true,
    // A proof of concept: only the chealt org's users (src/guard.js).
    admin: true,
    matches: (request, url) => isBookingsPath(url.pathname),
    handle: ({ request, env, userId }) => bookingsResponse(request, env, userId),
  },
];

export {
  bookingsResponse,
  firstBookableSlot,
  isBookingsPath,
  routes,
  slotProblem,
  takenByOperator,
};
