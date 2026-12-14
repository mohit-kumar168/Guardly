import { prisma } from "../../db/prisma";
import { Prisma } from "../../generated/prisma/client";
import { decodeCursor } from "../../utils";
import type { AggregateRow, FeedQuery, UsageQuery } from "./activity.types";

const throughDay = (day: string) => new Date(Date.parse(day) + 86400_000);

export const activityRepository = {
  transaction: prisma.$transaction.bind(prisma),
  lockDevice: (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw<
    { id: string }[]
  >`
    SELECT id FROM devices WHERE id = ${id}::uuid AND status = 'ACTIVE' FOR UPDATE
  `,
  context: (tx: Prisma.TransactionClient, id: string) =>
    tx.device.findUniqueOrThrow({
      where: { id },
      select: {
        childId: true,
        platform: true,
        desiredPolicyVersion: true,
        pairedAt: true,
        child: {
          select: {
            isActive: true,
            familyId: true,
            family: { select: { timezone: true } },
          },
        },
        capabilities: { where: { state: "ACTIVE" }, select: { key: true } },
      },
    }),
  existingBatch: (
    tx: Prisma.TransactionClient,
    deviceId: string,
    batchId: string,
  ) =>
    tx.ingestBatch.findUnique({
      where: { deviceId_batchId: { deviceId, batchId } },
      select: { responseSnapshot: true },
    }),
  sessions: (
    tx: Prisma.TransactionClient,
    data: Prisma.AppUsageSessionCreateManyInput[],
  ) => tx.appUsageSession.createManyAndReturn({ data, skipDuplicates: true }),
  visits: (
    tx: Prisma.TransactionClient,
    data: Prisma.WebsiteVisitCreateManyInput[],
  ) => tx.websiteVisit.createManyAndReturn({ data, skipDuplicates: true }),
  attempts: (
    tx: Prisma.TransactionClient,
    data: Prisma.BlockedAttemptCreateManyInput[],
  ) => tx.blockedAttempt.createManyAndReturn({ data, skipDuplicates: true }),
  saveBatch: (
    tx: Prisma.TransactionClient,
    data: Prisma.IngestBatchUncheckedCreateInput,
  ) => tx.ingestBatch.create({ data }),
  increment: (tx: Prisma.TransactionClient, rows: AggregateRow[]) => {
    if (!rows.length) return;
    // One statement keeps large batches inside the interactive transaction timeout.
    return tx.$executeRaw`
      INSERT INTO usage_daily_aggregates
        (id, "familyId", "childId", "deviceId", "localDate", kind, "subjectKey", source,
          seconds, "sessionCount", "blockedAttempts", "updatedAt")
      VALUES ${Prisma.join(
        rows.map(
          (row) => Prisma.sql`(
        gen_random_uuid(), ${row.familyId}::uuid, ${row.childId}::uuid, ${row.deviceId}::uuid,
        ${row.localDate}::date, ${row.kind}::"AggKind", ${row.subjectKey}, ${row.source}::"UsageSource",
        ${row.seconds}, ${row.sessionCount}, ${row.blockedAttempts}, now()
      )`,
        ),
      )}
      ON CONFLICT ("deviceId", "childId", "localDate", kind, "subjectKey", source) DO UPDATE SET
        seconds = usage_daily_aggregates.seconds + EXCLUDED.seconds,
        "sessionCount" = usage_daily_aggregates."sessionCount" + EXCLUDED."sessionCount",
        "blockedAttempts" = usage_daily_aggregates."blockedAttempts" + EXCLUDED."blockedAttempts",
        "updatedAt" = now()
    `;
  },
  usage: (familyId: string, childId: string, query: UsageQuery) =>
    prisma.usageDailyAggregate.groupBy({
      by: ["localDate", "subjectKey"],
      where: {
        familyId,
        childId,
        deviceId: query.deviceId,
        kind: (
          {
            day: "TOTAL",
            week: "TOTAL",
            hour: "TOTAL",
            app: "APP",
            category: "CATEGORY",
            domain: "DOMAIN",
          } as const
        )[query.groupBy],
        localDate: { gte: new Date(query.from), lt: throughDay(query.to) },
        ...(query.groupBy === "hour"
          ? { subjectKey: { not: "" } }
          : ["day", "week"].includes(query.groupBy)
            ? { subjectKey: "" }
            : {}),
      },
      _sum: { seconds: true, sessionCount: true, blockedAttempts: true },
      orderBy: [{ localDate: "asc" }, { subjectKey: "asc" }],
      take: 10001,
    }),
  feed: (familyId: string, childId: string, query: FeedQuery) => {
    const cursor = decodeCursor(query.cursor);
    const where = {
      familyId,
      childId,
      deviceId: query.deviceId,
      id: query.newest ? undefined : { gt: cursor },
    };
    const page = {
      cursor: query.newest && cursor ? { id: cursor } : undefined,
      skip: query.newest && cursor ? 1 : undefined,
    };
    const interval = { gte: new Date(query.from), lt: throughDay(query.to) };
    const orderBy = { id: "asc" } as const;
    const take = query.limit + 1;
    switch (query.kind) {
      case "sessions":
        return prisma.appUsageSession.findMany({
          where: { ...where, startedAt: interval },
          ...page,
          orderBy: query.newest
            ? [{ startedAt: "desc" }, { id: "desc" }]
            : orderBy,
          take,
        });
      case "visits":
        return prisma.websiteVisit.findMany({
          where: { ...where, visitedAt: interval },
          ...page,
          orderBy: query.newest
            ? [{ visitedAt: "desc" }, { id: "desc" }]
            : orderBy,
          take,
        });
      case "blockedAttempts":
        return prisma.blockedAttempt.findMany({
          where: { ...where, occurredAt: interval },
          ...page,
          orderBy: query.newest
            ? [{ occurredAt: "desc" }, { id: "desc" }]
            : orderBy,
          take,
        });
    }
  },
  apps: (familyId: string, childId: string) =>
    prisma.installedApp.findMany({
      where: {
        removedAt: null,
        device: { childId, child: { familyId }, status: "ACTIVE" },
      },
      orderBy: [{ label: "asc" }, { id: "asc" }],
      take: 2000,
      select: { appId: true, label: true, deviceId: true },
    }),
};
