import type { Request, Response, NextFunction } from "express";
import type { ZodSchema } from "zod";
import { ApiError } from "../utils/apiError";

export interface ValidatedData {
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
}

// Augment Express.Request to hold validated query/params separately
// (Express 5's req.query is a read-only getter — never assign to it)
declare global {
  namespace Express {
    interface Request {
      validated?: ValidatedData;
    }
  }
}

interface ValidateSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

/**
 * Validation middleware using Zod schemas.
 *
 * IMPORTANT: Express 5 makes req.query a read-only getter.
 * Validated query data is stored at req.validated.query instead.
 * Validated params data is stored at req.validated.params.
 * Validated body data overwrites req.body (safe — not read-only).
 */
export function validate(schemas: ValidateSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const errors: string[] = [];

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        const issues = result.error.issues.map(
          (i) => `${i.path.join(".")}: ${i.message}`,
        );
        errors.push(...issues);
      } else {
        req.body = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        const issues = result.error.issues.map(
          (i) => `${i.path.join(".")}: ${i.message}`,
        );
        errors.push(...issues);
      } else {
        req.validated = {
          ...req.validated,
          query: result.data as Record<string, unknown>,
        };
      }
    }

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        const issues = result.error.issues.map(
          (i) => `${i.path.join(".")}: ${i.message}`,
        );
        errors.push(...issues);
      } else {
        req.validated = {
          ...req.validated,
          params: result.data as Record<string, unknown>,
        };
      }
    }

    if (errors.length > 0) {
      next(
        ApiError.badRequest("Validation failed", errors, "VALIDATION_ERROR"),
      );
      return;
    }

    next();
  };
}
