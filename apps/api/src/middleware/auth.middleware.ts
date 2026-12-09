import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db/prisma";
import { verifyAccessToken, verifyDeviceAccessToken } from "../utils/jwt";
import type { FamilyRole } from "../generated/prisma/enums";

import "../types/express";
import { ApiError } from "../utils/apiError";

function getAccessToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.split(" ")[1];
  }
  const cookieToken: unknown = req.cookies?.accessToken;
  return typeof cookieToken === "string" ? cookieToken : undefined;
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  try {
    const token = getAccessToken(req);
    if (!token) {
      return next(ApiError.unauthorized("Authentication required"));
    }

    const payload = verifyAccessToken(token);

    const session = await prisma.session.findFirst({
      where: {
        id: payload.sessionId,
        userId: payload.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            familyId: true,
            isActive: true,
          },
        },
      },
    });

    if (!session?.user.isActive || session.user.role !== "PARENT") {
      return next(ApiError.unauthorized("Session expired or invalid"));
    }

    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: session.user.role,
      familyId: session.user.familyId,
    };
    req.session = { id: session.id };
    next();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError" ||
        error.name === "NotBeforeError")
    ) {
      return next(ApiError.unauthorized("Invalid or expired access token"));
    }
    next(error);
  }
}

/**
 * Authenticate a device using its device access token.
 * Sets req.device and req.deviceSession on the request.
 */
export async function authenticateDevice(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  try {
    const token = getAccessToken(req);
    if (!token) {
      return next(ApiError.unauthorized("Device authentication required"));
    }

    const payload = verifyDeviceAccessToken(token);

    const deviceSession = await prisma.deviceSession.findFirst({
      where: {
        id: payload.deviceSessionId,
        deviceId: payload.deviceId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        device: {
          select: {
            id: true,
            childId: true,
            familyId: true,
            platform: true,
            enforcementTier: true,
            name: true,
            status: true,
            child: { select: { familyId: true, isActive: true, role: true } },
          },
        },
      },
    });

    if (
      deviceSession?.device.status !== "ACTIVE" ||
      !deviceSession.device.child.isActive ||
      deviceSession.device.child.role !== "CHILD" ||
      !deviceSession.device.child.familyId ||
      (deviceSession.device.familyId !== null &&
        deviceSession.device.familyId !== deviceSession.device.child.familyId)
    ) {
      return next(
        ApiError.unauthorized("Device session expired or device revoked"),
      );
    }

    req.device = {
      id: deviceSession.device.id,
      childId: deviceSession.device.childId,
      familyId: deviceSession.device.child.familyId,
      platform: deviceSession.device.platform,
      enforcementTier: deviceSession.device.enforcementTier,
      name: deviceSession.device.name,
    };
    req.deviceSession = { id: deviceSession.id };

    // Update lastUsedAt asynchronously
    prisma.deviceSession
      .update({
        where: { id: deviceSession.id },
        data: { lastUsedAt: new Date() },
      })
      .catch(() => {}); // non-blocking, non-critical

    next();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError" ||
        error.name === "NotBeforeError")
    ) {
      return next(ApiError.unauthorized("Invalid or expired device token"));
    }
    next(error);
  }
}

async function resolveMembershipRole(
  userId: string,
  familyId: string,
): Promise<FamilyRole | null> {
  // The membership row is the tenant authorization source. Legacy User.familyId only identifies a preferred family.
  const member = await prisma.familyMember.findUnique({
    where: { familyId_userId: { familyId, userId } },
    select: { role: true },
  });
  if (member) return member.role;
  return null;
}

/**
 * Verify authenticated user belongs to :familyId (404 on cross-family access)
 * and optionally enforce allowed FamilyRole(s) (403 on insufficient role).
 */
export function requireFamilyRole(
  allowedRoles?: FamilyRole[],
  familyIdParam = "familyId",
) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }
    const familyId = req.params[familyIdParam] as string | undefined;
    if (!familyId) {
      return next(ApiError.badRequest("Family ID is required"));
    }
    try {
      const role = await resolveMembershipRole(req.user.id, familyId);
      if (!role) {
        return next(ApiError.notFound("Family not found"));
      }
      if (allowedRoles && !allowedRoles.includes(role)) {
        return next(ApiError.forbidden("Insufficient family permissions"));
      }
      req.familyId = familyId;
      req.familyRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Verify authenticated parent has membership in the child's family (404 otherwise).
 */
export function requireChildAccess(
  allowedRoles?: FamilyRole[],
  childIdParam = "childId",
) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }
    const childId = req.params[childIdParam] as string | undefined;
    if (!childId) {
      return next(ApiError.badRequest("Child ID is required"));
    }
    try {
      const child = await prisma.user.findFirst({
        where: { id: childId, role: "CHILD", isActive: true },
        select: { id: true, familyId: true },
      });
      if (!child?.familyId) {
        return next(ApiError.notFound("Child not found"));
      }
      const role = await resolveMembershipRole(req.user.id, child.familyId);
      if (!role) {
        return next(ApiError.notFound("Child not found"));
      }
      if (allowedRoles && !allowedRoles.includes(role)) {
        return next(ApiError.forbidden("Insufficient family permissions"));
      }
      req.familyId = child.familyId;
      req.familyRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Verify authenticated parent has membership in the device's family (404 otherwise).
 */
export function requireDeviceAccess(
  allowedRoles?: FamilyRole[],
  deviceIdParam = "deviceId",
) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }
    const deviceId = req.params[deviceIdParam] as string | undefined;
    if (!deviceId) {
      return next(ApiError.badRequest("Device ID is required"));
    }
    try {
      const device = await prisma.device.findUnique({
        where: { id: deviceId },
        select: {
          id: true,
          familyId: true,
          child: { select: { familyId: true, role: true, isActive: true } },
        },
      });
      const resolvedFamilyId = device?.familyId ?? device?.child.familyId;
      if (
        !device ||
        !resolvedFamilyId ||
        device.child.familyId !== resolvedFamilyId ||
        !device.child.isActive ||
        device.child.role !== "CHILD"
      ) {
        return next(ApiError.notFound("Device not found"));
      }
      const role = await resolveMembershipRole(req.user.id, resolvedFamilyId);
      if (!role) {
        return next(ApiError.notFound("Device not found"));
      }
      if (allowedRoles && !allowedRoles.includes(role)) {
        return next(ApiError.forbidden("Insufficient family permissions"));
      }
      req.familyId = resolvedFamilyId;
      req.familyRole = role;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Verify device JWT matches :deviceId in the URL path.
 */
export function requireOwnDevice(deviceIdParam = "deviceId") {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.device) {
      return next(ApiError.unauthorized("Device authentication required"));
    }
    const deviceId = req.params[deviceIdParam] as string | undefined;
    if (!deviceId || deviceId !== req.device.id) {
      return next(
        ApiError.forbidden("Device token cannot access another device"),
      );
    }
    next();
  };
}
