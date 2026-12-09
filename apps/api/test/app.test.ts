import { describe, expect, it, test } from "bun:test";
import request from "supertest";
import { app } from "../src/app";

describe("API app", () => {
  it("serves the health check without starting a server", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.data.service).toBe("guardly-api");
  });

  it("mounts auth routes under the versioned API path", async () => {
    // Invalid input should stop at validation and not need a database connection.
    const response = await request(app).post("/api/v1/auth/register").send({});

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("VALIDATION_ERROR");
  });
});

test("cookie-authenticated mutations require an allowed browser origin", async () => {
  const result = await request(app)
    .post("/api/v1/auth/refresh")
    .set("Origin", "https://untrusted.example")
    .set("Cookie", "refreshToken=untrusted")
    .send({});
  expect(result.status).toBe(403);
  expect(result.body.requestId).toBe(result.headers["x-request-id"]);
});
