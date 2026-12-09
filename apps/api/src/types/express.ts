import type { FamilyRole } from "../generated/prisma/enums";

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string | null;
  role: string;
  familyId: string | null;
}

export interface AuthenticatedSession {
  id: string;
}

export interface AuthenticatedDevice {
  id: string;
  childId: string;
  familyId: string;
  platform: string;
  enforcementTier: string;
  name: string;
}

export interface AuthenticatedDeviceSession {
  id: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      session?: AuthenticatedSession;
      device?: AuthenticatedDevice;
      deviceSession?: AuthenticatedDeviceSession;
      familyId?: string;
      familyRole?: FamilyRole;
      requestId?: string;
    }
  }
}
