import { describe, expect, it, test } from "bun:test";
import request from "supertest";
import express from "express";
import { errorHandler } from "../src/middleware/error.middleware";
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

test("database socket interruptions return a retryable response", async () => {
  const server = express();
  server.get("/interrupted", () => {
    throw new Error("Connection terminated unexpectedly");
  });
  server.use(errorHandler);

  const response = await request(server).get("/interrupted").expect(503);
  expect(response.body.code).toBe("DATABASE_UNAVAILABLE");
});

test("unrelated errors remain internal errors", async () => {
  const server = express();
  server.get("/broken", () => {
    throw new Error("Unexpected failure");
  });
  server.use(errorHandler);

  const response = await request(server).get("/broken").expect(500);
  expect(response.body.code).toBe("INTERNAL");
});
