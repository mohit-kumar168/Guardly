import { prisma } from "../../db/prisma";
import type { Prisma } from "../../generated/prisma/client";
import { decodeCursor } from "../../utils";

export interface CreateAuditLogData {
  familyId?: string | null;
  userId?: string | null;
  actorDeviceId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Prisma.InputJsonValue;
  ipAddress?: string;
  userAgentHash?: string;
}

export interface FindAuditLogsOptions {
  limit: number;
  cursor?: string;
  action?: string;
  from?: Date;
  to?: Date;
}

export const auditRepository = {
  createLog: (data: CreateAuditLogData) => {
    return prisma.auditLog.create({ data });
  },

  findByFamily: (
    familyId: string,
    { limit, cursor, action, from, to }: FindAuditLogsOptions,
  ) => {
    const decoded = decodeCursor(cursor);
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (from) createdAtFilter.gte = from;
    if (to) createdAtFilter.lte = to;

    const where: Prisma.AuditLogWhereInput = {
      familyId,
      ...(action ? { action } : {}),
      ...(from || to ? { createdAt: createdAtFilter } : {}),
    };

    return prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      cursor: decoded ? { id: decoded } : undefined,
      skip: decoded ? 1 : 0,
    });
  },
};
