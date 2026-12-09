import { prisma } from "../../db/prisma";
import { decodeCursor, type CursorQuery } from "../../utils";
import type { PolicyDocument } from "../policy/policy.types";
import type { ChildInput, ChildUpdate } from "./children.types";

const profile = {
  id: true,
  name: true,
  familyId: true,
  birthYear: true,
  avatarColor: true,
} as const;

export const childrenRepository = {
  list: (familyId: string, query: CursorQuery) =>
    prisma.user.findMany({
      where: {
        familyId,
        role: "CHILD",
        isActive: true,
        id: { gt: decodeCursor(query.cursor) },
      },
      orderBy: { id: "asc" },
      take: query.limit + 1,
      select: profile,
    }),
  find: (familyId: string, childId: string) =>
    prisma.user.findFirst({
      where: { id: childId, familyId, role: "CHILD", isActive: true },
      select: profile,
    }),
  familyTimezone: (id: string) =>
    prisma.family.findUniqueOrThrow({
      where: { id },
      select: { timezone: true },
    }),
  create: (
    familyId: string,
    actorId: string,
    input: ChildInput,
    document: PolicyDocument,
  ) =>
    prisma.$transaction(async (tx) => {
      const child = await tx.user.create({
        data: { ...input, id: document.childId, familyId, role: "CHILD" },
        select: profile,
      });
      await tx.policy.create({
        data: {
          childId: child.id,
          familyId,
          document,
          timezone: document.timezone,
          versions: {
            create: {
              version: 1,
              document,
              createdById: actorId,
              changeNote: "Initial policy",
            },
          },
        },
      });
      await tx.auditLog.create({
        data: {
          familyId,
          userId: actorId,
          action: "CHILD_CREATED",
          targetId: child.id,
        },
      });
      return child;
    }),
  update: (familyId: string, childId: string, input: ChildUpdate) =>
    prisma.user.update({
      where: { id: childId, familyId, role: "CHILD", isActive: true },
      data: input,
      select: profile,
    }),
  remove: (familyId: string, childId: string, actorId: string, name: string) =>
    prisma.$transaction(async (tx) => {
      const removed = await tx.user.deleteMany({
        where: { id: childId, familyId, role: "CHILD", name },
      });
      if (!removed.count) return false;
      // Device relations cascade, but invitations to pair and notification metadata have no child FK.
      await tx.appUsageSession.deleteMany({ where: { familyId, childId } });
      await tx.websiteVisit.deleteMany({ where: { familyId, childId } });
      await tx.blockedAttempt.deleteMany({ where: { familyId, childId } });
      await tx.usageDailyAggregate.deleteMany({ where: { familyId, childId } });
      await tx.devicePairing.deleteMany({ where: { familyId, childId } });
      await tx.notification.deleteMany({ where: { familyId, childId } });
      await tx.auditLog.create({
        data: {
          familyId,
          userId: actorId,
          action: "CHILD_DELETED",
          targetId: childId,
        },
      });
      return true;
    }),
};
