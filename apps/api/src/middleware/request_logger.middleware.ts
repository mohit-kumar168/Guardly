import type { Request, Response, NextFunction } from "express";
import { randomUUID } from "node:crypto";
import pinoHttp from "pino-http";
import { logger } from "../config/logger";

/**
 * Inject a unique request ID on every incoming request.
 * Sets req.requestId and the X-Request-ID response header.
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incomingId = req.headers["x-request-id"];
  const requestId =
    typeof incomingId === "string" && /^[a-z0-9._-]{1,100}$/i.test(incomingId)
      ? incomingId
      : randomUUID();
  req.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
}

/**
 * Pino HTTP logger middleware with sensitive field redaction.
 */
export const requestLogger = pinoHttp({
  logger,
  customProps: (req) => ({
    // @ts-expect-error - augmented field
    requestId: req.requestId,
  }),
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie"],
    censor: "[REDACTED]",
  },
  customLogLevel: (_req, res) => {
    if (res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  serializers: {
    req: (req) => ({
      method: req.method,
      id: req.id,
    }),
    res: (res) => ({
      statusCode: res.statusCode,
    }),
  },
});
