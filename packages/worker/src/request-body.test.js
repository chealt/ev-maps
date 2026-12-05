import { describe, expect, test } from "bun:test";
import { MAX_REQUEST_BYTES, isBodyTooLarge } from "./request-body.js";

const URL = "https://ev.chealt.com/api/errors";

// A request whose body is a stream, so it declares no length (as a chunked
// one doesn't).
const streamed = (text) =>
  new Request(URL, {
    method: "POST",
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    }),
    duplex: "half",
  });

describe("isBodyTooLarge", () => {
  test("takes a request without a body", async () => {
    expect(await isBodyTooLarge(new Request(URL))).toBe(false);
    expect(await isBodyTooLarge(new Request(URL, { method: "POST" }))).toBe(false);
  });

  test("answers from the declared length, without reading the body", async () => {
    const fits = new Request(URL, {
      method: "POST",
      headers: { "content-length": String(MAX_REQUEST_BYTES) },
      body: "x",
    });
    expect(await isBodyTooLarge(fits)).toBe(false);
    expect(fits.bodyUsed).toBe(false);

    const over = new Request(URL, {
      method: "POST",
      headers: { "content-length": String(MAX_REQUEST_BYTES + 1) },
      body: "x",
    });
    expect(await isBodyTooLarge(over)).toBe(true);
    expect(over.bodyUsed).toBe(false);
  });

  test("refuses a declared length that isn't one", async () => {
    for (const contentLength of ["-1", "abc", "1e12", "1.5"]) {
      const request = new Request(URL, {
        method: "POST",
        headers: { "content-length": contentLength },
        body: "x",
      });
      expect(await isBodyTooLarge(request)).toBe(true);
    }
  });

  test("reads a body without a declared length, leaving it for the route", async () => {
    const request = streamed("a small body");
    expect(await isBodyTooLarge(request)).toBe(false);
    expect(await request.text()).toBe("a small body");
  });

  test("refuses a body without a declared length that's over the limit", async () => {
    const request = streamed("0123456789");
    expect(await isBodyTooLarge(request, 9)).toBe(true);
    expect(await isBodyTooLarge(request, 10)).toBe(false);
  });
});
