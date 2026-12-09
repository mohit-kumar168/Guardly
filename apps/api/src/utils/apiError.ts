/**
 * Standardized API Error class for operational errors.
 */
export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errors: unknown[];
  public readonly success: boolean = false;
  public readonly isOperational: boolean = true;
  public readonly data: unknown = null;
  public readonly code: string | undefined;

  constructor(
    statusCode: number,
    message: string = "Something went wrong",
    errors: unknown[] = [],
    stack: string = "",
    code?: string,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.code = code;

    if (stack) {
      this.stack = stack;
    } else if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  static badRequest(
    message = "Bad Request",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(400, message, errors, "", code);
  }

  static unauthorized(
    message = "Unauthorized",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(401, message, errors, "", code);
  }

  static forbidden(
    message = "Forbidden",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(403, message, errors, "", code);
  }

  static notFound(
    message = "Resource Not Found",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(404, message, errors, "", code);
  }

  static conflict(
    message = "Conflict",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(409, message, errors, "", code);
  }

  static unprocessable(
    message = "Unprocessable Entity",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(422, message, errors, "", code);
  }

  static tooManyRequests(
    message = "Too Many Requests",
    errors: unknown[] = [],
    code = "RATE_LIMITED",
  ): ApiError {
    return new ApiError(429, message, errors, "", code);
  }

  static gone(
    message = "Gone",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(410, message, errors, "", code);
  }

  static upgradeRequired(
    message = "Upgrade Required",
    errors: unknown[] = [],
    code = "UPGRADE_REQUIRED",
  ): ApiError {
    return new ApiError(426, message, errors, "", code);
  }

  static internal(
    message = "Internal Server Error",
    errors: unknown[] = [],
    code?: string,
  ): ApiError {
    return new ApiError(500, message, errors, "", code);
  }
}
