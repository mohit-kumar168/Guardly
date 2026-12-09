import type { Prisma } from "../../generated/prisma/client";
import { z } from "zod";
import { cursorQuerySchema } from "../../utils";

export const familyAuditParamsSchema = z.object({
  familyId: z.string().uuid(),
});

export const listAuditLogsQuerySchema = cursorQuerySchema.extend({
  action: z.string().min(1).max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type FamilyAuditParams = z.infer<typeof familyAuditParamsSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;

export interface RecordAuditInput {
  familyId?: string | null;
  userId?: string | null;
  actorDeviceId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Prisma.InputJsonObject;
  ipAddress?: string;
  userAgent?: string;
}
