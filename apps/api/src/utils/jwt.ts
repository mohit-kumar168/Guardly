import { randomUUID } from "node:crypto";
import jwt, { JsonWebTokenError, type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Parse a duration string like "15m", "7d", "60m" into milliseconds. */
export function parseDurationToMs(duration: string): number {
  const match = duration.match(/^(\d+)(ms|s|m|h|d)$/);
  if (!match) throw new Error(`Invalid duration: ${duration}`);
  const value = Number(match[1]);
  const unit = match[2] ?? "ms";
  const multipliers: Record<string, number> = {
    ms: 1,
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return value * (multipliers[unit] ?? 0);
}

// ---------------------------------------------------------------------------
// User / Parent tokens
// ---------------------------------------------------------------------------

export interface TokenUserPayload {
  userId: string;
  sessionId: string;
  role: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export function signAccessToken(payload: TokenUserPayload): string {
  return jwt.sign({ ...payload, typ: "user" }, env.JWT_ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export function signRefreshToken(payload: TokenUserPayload): string {
  return jwt.sign({ ...payload, typ: "user" }, env.JWT_REFRESH_SECRET, {
    algorithm: "HS256",
    jwtid: randomUUID(),
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): TokenUserPayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ["HS256"],
  });
  if (
    typeof payload === "string" ||
    typeof payload.userId !== "string" ||
    typeof payload.sessionId !== "string" ||
    typeof payload.role !== "string" ||
    payload.typ !== "user"
  ) {
    throw new JsonWebTokenError("Invalid access token");
  }
  return {
    userId: payload.userId,
    sessionId: payload.sessionId,
    role: payload.role,
  };
}

export function verifyRefreshToken(token: string): TokenUserPayload {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ["HS256"],
  });
  if (
    typeof payload === "string" ||
    typeof payload.userId !== "string" ||
    typeof payload.sessionId !== "string" ||
    typeof payload.role !== "string" ||
    payload.typ !== "user"
  ) {
    throw new JsonWebTokenError("Invalid refresh token");
  }
  return {
    userId: payload.userId,
    sessionId: payload.sessionId,
    role: payload.role,
  };
}

export function generateAuthTokens(payload: TokenUserPayload): AuthTokens {
  return {
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

// ---------------------------------------------------------------------------
// Device tokens
// ---------------------------------------------------------------------------

export interface TokenDevicePayload {
  deviceId: string;
  childId: string;
  familyId: string;
  platform: string;
  enforcementTier: string;
  deviceSessionId: string;
}

export interface DeviceAuthTokens {
  accessToken: string;
  refreshToken: string;
}

export function signDeviceAccessToken(payload: TokenDevicePayload): string {
  return jwt.sign(
    { ...payload, sub: payload.deviceId, typ: "device" },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: "HS256",
      expiresIn: env.DEVICE_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
    },
  );
}

export function signDeviceRefreshToken(payload: TokenDevicePayload): string {
  return jwt.sign(
    { ...payload, sub: payload.deviceId, typ: "device" },
    env.JWT_REFRESH_SECRET,
    {
      algorithm: "HS256",
      jwtid: randomUUID(),
      expiresIn: env.DEVICE_REFRESH_EXPIRES_IN as SignOptions["expiresIn"],
    },
  );
}

export function verifyDeviceAccessToken(token: string): TokenDevicePayload {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ["HS256"],
  });
  if (
    typeof payload === "string" ||
    typeof payload.deviceId !== "string" ||
    typeof payload.childId !== "string" ||
    typeof payload.familyId !== "string" ||
    typeof payload.platform !== "string" ||
    typeof payload.enforcementTier !== "string" ||
    typeof payload.deviceSessionId !== "string" ||
    payload.typ !== "device"
  ) {
    throw new JsonWebTokenError("Invalid device access token");
  }
  return {
    deviceId: payload.deviceId,
    childId: payload.childId,
    familyId: payload.familyId,
    platform: payload.platform,
    enforcementTier: payload.enforcementTier,
    deviceSessionId: payload.deviceSessionId,
  };
}

export function verifyDeviceRefreshToken(token: string): TokenDevicePayload {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ["HS256"],
  });
  if (
    typeof payload === "string" ||
    typeof payload.deviceId !== "string" ||
    typeof payload.childId !== "string" ||
    typeof payload.familyId !== "string" ||
    typeof payload.platform !== "string" ||
    typeof payload.enforcementTier !== "string" ||
    typeof payload.deviceSessionId !== "string" ||
    payload.typ !== "device"
  ) {
    throw new JsonWebTokenError("Invalid device refresh token");
  }
  return {
    deviceId: payload.deviceId,
    childId: payload.childId,
    familyId: payload.familyId,
    platform: payload.platform,
    enforcementTier: payload.enforcementTier,
    deviceSessionId: payload.deviceSessionId,
  };
}

export function generateDeviceAuthTokens(
  payload: TokenDevicePayload,
): DeviceAuthTokens {
  return {
    accessToken: signDeviceAccessToken(payload),
    refreshToken: signDeviceRefreshToken(payload),
  };
}
