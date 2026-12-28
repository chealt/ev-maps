import { describe, expect, test } from "bun:test";
import { notFound } from "./dev-api.js";

const response = () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  return res;
};

describe("the dev API fallback", () => {
  test("answers an unmatched API request with a 404 and drains its body", () => {
    let resumed = false;
    const req = {
      url: "/api/usage",
      resume() {
        resumed = true;
      },
    };
    const res = response();
    let nextCalled = false;

    notFound(req, res, () => {
      nextCalled = true;
    });

    expect(resumed).toBe(true);
    expect(nextCalled).toBe(false);
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(JSON.parse(res.body)).toEqual({ error: "Not found" });
  });

  test("leaves page requests to Astro", () => {
    const res = response();
    let nextCalled = false;

    notFound({ url: "/en/admin/errors/" }, res, () => {
      nextCalled = true;
    });

    expect(nextCalled).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe("");
  });
});
