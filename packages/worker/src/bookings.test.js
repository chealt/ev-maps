import { describe, expect, test } from "bun:test";
import { isAdmin } from "./admin-area.js";
import {
  bookingsResponse,
  firstBookableSlot,
  routes,
  slotProblem,
  takenByOperator,
} from "./bookings.js";
import { upsertChargers } from "./db.js";
import { guard } from "./guard.js";
import { testD1 } from "./test-d1.js";

const HOUR = 60 * 60 * 1000;
// 10:20 UTC: the first bookable slot starts at 12:00.
const NOW = Date.UTC(2026, 10, 1, 10, 20);
const CHARGER = "ocm:1";

const createEnv = async () => {
  const db = testD1("../migrations/0001_chargers.sql", "../migrations/0014_bookings.sql");
  await upsertChargers(
    db,
    [{ source: "ocm", sourceId: "1", name: "Harbor Hub", lat: 47.5, lng: 19.05, connectors: [] }],
    NOW
  );
  return { DB: db, ADMIN_EMAIL_DOMAIN: "chealt.com" };
};

const call = (env, method, path, { body, userId = "user-1", now = NOW } = {}) =>
  bookingsResponse(
    new Request(`https://ev.chealt.com${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    userId,
    now
  );

// The bookable slots the fake operator leaves free, from the first one on.
const freeSlots = (chargerId = CHARGER) =>
  Array.from({ length: 24 }, (_, index) => firstBookableSlot(NOW) + index * HOUR).filter(
    (start) => !takenByOperator(chargerId, start)
  );

const book = (env, start, options = {}) =>
  call(env, "POST", "/api/bookings", { body: { chargerId: CHARGER, start }, ...options });

describe("slotProblem", () => {
  test("only allows slots on the hour starting at least an hour from now", () => {
    const [free] = freeSlots();
    expect(slotProblem(CHARGER, free, NOW)).toBeNull();
    expect(slotProblem(CHARGER, free, free - HOUR)).toBeNull();
    expect(slotProblem(CHARGER, free, free - HOUR + 1)).toBe(
      "Book at least an hour before arrival"
    );
    expect(slotProblem(CHARGER, free + 60_000, NOW)).toBe("A slot starts on the hour");
    expect(slotProblem(CHARGER, "12:00", NOW)).toBe("A slot starts on the hour");
    expect(slotProblem(CHARGER, firstBookableSlot(NOW) + 48 * HOUR, NOW)).toBe("Too far ahead");
  });
});

describe("bookingsResponse", () => {
  test("lists a day of slots, the fake operator's and booked ones unavailable", async () => {
    const env = await createEnv();
    const [free] = freeSlots();
    expect((await book(env, free)).status).toBe(201);

    const { slots } = await (
      await call(env, "GET", `/api/bookings/slots?chargerId=${CHARGER}`)
    ).json();
    expect(slots).toHaveLength(24);
    expect(slots[0].start).toBe(Date.UTC(2026, 10, 1, 12));
    expect(slots.find((slot) => slot.start === free)).toEqual({
      start: free,
      end: free + HOUR,
      available: false,
    });
    expect(slots.filter((slot) => slot.available).map((slot) => slot.start)).toEqual(
      freeSlots().slice(1)
    );
  });

  test("refuses a booking less than an hour before it starts", async () => {
    const env = await createEnv();
    const [free] = freeSlots();
    const response = await book(env, free, { now: free - HOUR + 60_000 });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("Book at least an hour before arrival");
  });

  test("refuses a second booking of the same slot, and allows it once cancelled", async () => {
    const env = await createEnv();
    const [free] = freeSlots();
    const first = await (await book(env, free)).json();
    expect(first).toMatchObject({ chargerId: CHARGER, start: free, status: "pending" });

    const taken = await book(env, free, { userId: "user-2" });
    expect(taken.status).toBe(409);

    expect((await call(env, "DELETE", `/api/bookings/${first.id}`)).status).toBe(200);
    expect((await book(env, free, { userId: "user-2" })).status).toBe(201);
  });

  test("the database refuses an overlapping booking that skips the check", async () => {
    const env = await createEnv();
    const [free] = freeSlots();
    const insert = (userId) =>
      env.DB.sqlite
        .query(
          `INSERT INTO bookings (charger_id, user_id, slot_start, slot_end, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(CHARGER, userId, free, free + HOUR, NOW);
    insert("user-1");
    expect(() => insert("user-2")).toThrow(/UNIQUE/);
  });

  test("refuses the fake operator's slots and unknown chargers", async () => {
    const env = await createEnv();
    const operatorSlot = Array.from(
      { length: 24 },
      (_, index) => firstBookableSlot(NOW) + index * HOUR
    ).find((start) => takenByOperator(CHARGER, start));
    expect((await book(env, operatorSlot)).status).toBe(409);
    const unknown = await call(env, "POST", "/api/bookings", {
      body: { chargerId: "ocm:2", start: freeSlots("ocm:2")[0] },
    });
    expect(unknown.status).toBe(404);
  });

  test("lists and cancels only the user's own bookings", async () => {
    const env = await createEnv();
    const [free] = freeSlots();
    const { id } = await (await book(env, free)).json();

    expect((await call(env, "DELETE", `/api/bookings/${id}`, { userId: "user-2" })).status).toBe(
      404
    );
    expect(
      (await (await call(env, "GET", "/api/bookings", { userId: "user-2" })).json()).bookings
    ).toEqual([]);
    expect((await call(env, "DELETE", `/api/bookings/${id}`)).status).toBe(200);
    expect((await call(env, "DELETE", `/api/bookings/${id}`)).status).toBe(404);
    expect((await (await call(env, "GET", "/api/bookings")).json()).bookings).toEqual([
      { id, chargerId: CHARGER, start: free, end: free + HOUR, status: "cancelled" },
    ]);
  });
});

describe("bookings route", () => {
  test("is only for the chealt org's users", async () => {
    const env = { ADMIN_EMAIL_DOMAIN: "chealt.com" };
    const [route] = routes;
    const request = new Request("https://ev.chealt.com/api/bookings", {
      headers: { "user-agent": "Mozilla/5.0 Chrome/130.0.0.0" },
    });
    const as = (user) =>
      guard(
        request,
        env,
        route,
        async () => user,
        (u) => isAdmin(env, u)
      );

    expect((await as(null)).refused.status).toBe(401);
    expect((await as({ id: "user-1", email: "ada@example.com" })).refused.status).toBe(403);
    expect((await as({ id: "user-2", email: "grace@chealt.com" })).userId).toBe("user-2");
  });
});
