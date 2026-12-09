import { activityRouter } from "./modules/activity/activity.routes";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { prisma } from "./db/prisma";
import { familiesRouter } from "./modules/families/families.routes";
import { childrenRouter } from "./modules/children/children.routes";
import { env } from "./config/env";
import {
  requestIdMiddleware,
  requestLogger,
} from "./middleware/request_logger.middleware";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { auditRouter } from "./modules/audit/audit.routes";
import { authRouter, meRouter } from "./modules/auth/auth.routes";
import { catalogRouter } from "./modules/catalog/catalog.routes";
import { devicesRouter } from "./modules/devices/devices.routes";
import { notificationsRouter } from "./modules/notifications/notifications.routes";
import { policyRouter } from "./modules/policy/policy.routes";
import { ApiError } from "./utils/apiError";
import { ApiResponse } from "./utils/apiResponse";

export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", env.TRUST_PROXY_HOPS);
const browserOrigins = new Set(
  env.CORS_ORIGINS.split(",").map((origin) => origin.trim()),
);
app.use(requestIdMiddleware, requestLogger);
app.use(helmet());
app.use(
  cors({
    origin: [...browserOrigins],
    credentials: true,
  }),
);
app.use(cookieParser());
app.use("/api/v1", (req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  const browserRequest =
    req.get("X-Guardly-Client") === "web" ||
    req.cookies?.accessToken ||
    req.cookies?.refreshToken;
  if (
    browserRequest &&
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    !browserOrigins.has(req.get("Origin") ?? "")
  ) {
    return next(ApiError.forbidden("Browser request origin is not allowed"));
  }
  next();
});
app.use(express.json({ limit: "512kb" }));

app.get("/health", (_req, res) => {
  return ApiResponse.success(
    {
      service: "guardly-api",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    },
    "Guardly API is healthy",
  ).send(res);
});

app.get("/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    ApiResponse.success({ ready: true }).send(res);
  } catch {
    new ApiResponse(503, null, "Database unavailable").send(res);
  }
});

app.use("/api/v1", familiesRouter, childrenRouter, activityRouter);

// Every module router is mounted here so its endpoints are reachable under /api/v1.
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/me", meRouter);
app.use("/api/v1", devicesRouter);
app.use("/api/v1", policyRouter);
app.use("/api/v1/catalog", catalogRouter);
app.use("/api/v1/notifications", notificationsRouter);
app.use("/api/v1", auditRouter);

app.use(notFoundHandler);
app.use(errorHandler);
