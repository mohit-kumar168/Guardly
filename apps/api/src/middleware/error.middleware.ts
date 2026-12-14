import type { ErrorRequestHandler, RequestHandler } from "express";
import { ApiError } from "../utils/apiError";
import { logger } from "../config/logger";

const databaseUnavailableCodes = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "08000",
  "08001",
  "08003",
  "08006",
  "57P01",
  "57P02",
  "57P03",
  "53300",
]);

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(ApiError.notFound("Route not found", [], "NOT_FOUND"));
};

export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  req,
  res,
  next,
) => {
  if (res.headersSent) return next(error);

  let problem: ApiError;
  if (error instanceof ApiError) {
    problem = error;
  } else {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined;
    const type =
      typeof error === "object" && error !== null && "type" in error
        ? error.type
        : undefined;
    const driverCode =
      error instanceof Error &&
      error.cause &&
      typeof error.cause === "object" &&
      "code" in error.cause
        ? error.cause.code
        : undefined;
    // node-postgres can emit a disconnected socket error without a PostgreSQL code.
    const disconnected =
      error instanceof Error &&
      [
        "Connection terminated unexpectedly",
        "Connection terminated due to connection timeout",
        "timeout exceeded when trying to connect",
      ].includes(error.message);
    const unavailable =
      disconnected ||
      [code, driverCode].some(
        (value) =>
          typeof value === "string" && databaseUnavailableCodes.has(value),
      );
    switch (unavailable ? "DATABASE_UNAVAILABLE" : (code ?? type)) {
      case "DATABASE_UNAVAILABLE":
        logger.warn(
          {
            code,
            driverCode,
            requestId: req.requestId,
            method: req.method,
            route: req.route?.path,
          },
          "Database connection temporarily unavailable",
        );
        problem = new ApiError(
          503,
          "The database connection was interrupted. Please try again.",
          [],
          "",
          "DATABASE_UNAVAILABLE",
        );
        break;
      case "entity.parse.failed":
        problem = ApiError.badRequest(
          "Malformed JSON payload",
          [],
          "VALIDATION_ERROR",
        );
        break;
      case "entity.too.large":
        problem = new ApiError(
          413,
          "Request payload too large",
          [],
          "",
          "PAYLOAD_TOO_LARGE",
        );
        break;
      case "encoding.unsupported":
      case "charset.unsupported":
        problem = new ApiError(
          415,
          "Unsupported request encoding",
          [],
          "",
          "UNSUPPORTED_MEDIA_TYPE",
        );
        break;
      case "P2002":
      case "P2034":
        problem = ApiError.conflict(
          "Resource changed or already exists",
          [],
          "CONFLICT",
        );
        break;
      case "P2025":
        problem = ApiError.notFound("Resource not found", [], "NOT_FOUND");
        break;
      default:
        // Prisma and parser messages can embed request payloads or connection details.
        logger.error(
          {
            code,
            name: error instanceof Error ? error.name : undefined,
            requestId: req.requestId,
            method: req.method,
            route: req.route?.path,
          },
          "Unhandled application error",
        );
        problem = ApiError.internal("Internal server error", [], "INTERNAL");
    }
  }

  res.status(problem.statusCode).json({
    success: false,
    statusCode: problem.statusCode,
    code:
      problem.code ??
      (
        {
          400: "BAD_REQUEST",
          401: "UNAUTHENTICATED",
          403: "FORBIDDEN",
          404: "NOT_FOUND",
          409: "CONFLICT",
          410: "GONE",
          503: "UNAVAILABLE",
        } as Record<number, string>
      )[problem.statusCode] ??
      "REQUEST_FAILED",
    message: problem.message,
    errors: problem.errors,
    requestId: req.requestId,
  });
};
