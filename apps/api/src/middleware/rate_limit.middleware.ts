import type { Request, Response, NextFunction } from "express";
import { ApiError } from "../utils/apiError";

interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyBy?: "ip" | "user" | "device";
  message?: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

/**
 * Simple in-memory token bucket rate limiter.
 * For production use pg-boss or a Postgres-backed rate limit table.
 * This in-memory implementation is sufficient for the MVP.
 */
export function createRateLimiter(options: RateLimitOptions) {
  const {
    windowMs,
    max,
    keyBy = "ip",
    message = "Too many requests, please try again later",
  } = options;
  const buckets = new Map<string, BucketEntry>();

  // Periodically clean up stale entries
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
  }, windowMs * 2).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    let key: string;

    if (keyBy === "user" && req.user?.id) {
      key = `u:${req.user.id}`;
    } else if (keyBy === "device" && req.device?.id) {
      key = `d:${req.device.id}`;
    } else {
      // Express accepts forwarding headers only from explicitly configured proxies.
      key = `ip:${req.ip ?? req.socket.remoteAddress ?? "unknown"}`;
    }

    // Keep unrelated auth endpoints from exhausting each other's budget for users on shared networks.
    if (typeof req.route?.path === "string") {
      key = `${key}:${req.method}:${req.baseUrl}${req.route.path}`;
    }

    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      res.setHeader("RateLimit-Limit", max);
      res.setHeader("RateLimit-Remaining", max - 1);
      res.setHeader("RateLimit-Reset", Math.ceil((now + windowMs) / 1000));
      next();
      return;
    }

    existing.count++;
    const remaining = Math.max(0, max - existing.count);
    const resetSecs = Math.ceil(existing.resetAt / 1000);

    res.setHeader("RateLimit-Limit", max);
    res.setHeader("RateLimit-Remaining", remaining);
    res.setHeader("RateLimit-Reset", resetSecs);

    if (existing.count > max) {
      const retryAfter = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader("Retry-After", retryAfter);
      next(ApiError.tooManyRequests(message));
      return;
    }

    next();
  };
}

// Pre-configured limiters
export const authLimiter = createRateLimiter({
  windowMs: 60_000, // 1 minute
  max: 10,
  keyBy: "ip",
  message: "Too many authentication attempts, please try again in a minute",
});

export const forgotPasswordLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 5,
  keyBy: "ip",
  message: "Too many password reset requests, please try again in a minute",
});
