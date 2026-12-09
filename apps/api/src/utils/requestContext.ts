import { ApiError } from "./apiError";

// A missing value here means the route omitted its authentication or validation middleware.
export function requestContext<T>(value: T | null | undefined): T {
  if (value == null) throw ApiError.internal("Request context is missing");
  return value;
}
