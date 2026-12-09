import { prisma } from "../db/prisma";
import { logger } from "../config/logger";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionResult {
  heartbeatsDeleted: number;
  websiteVisitsDeleted: number;
  usageSessionsDeleted: number;
  blockedAttemptsDeleted: number;
  expiredPairingsDeleted: number;
  expiredTokensDeleted: number;
  auditLogsDeleted: number;
  expiredSessionsDeleted: number;
  oldAggregatesDeleted: number;
  expiredInvitationsDeleted: number;
  oldBatchesDeleted: number;
}

/**
 * Enforce retention policy defaults from GUARDLY_PROJECT_PLAN.md:
 * - Heartbeats: 7 days
 * - Website visits: 30 days
 * - Raw usage sessions & blocked attempts: 90 days
 * - Audit logs: 365 days
 * - Expired pairings & verification tokens: 1 day past expiry
 */
export async function runRetentionJob(
  now = new Date(),
): Promise<RetentionResult> {
  const t = now.getTime();
  const cutoff1d = new Date(t - 1 * DAY_MS);
  const cutoff7d = new Date(t - 7 * DAY_MS);
  const cutoff30d = new Date(t - 30 * DAY_MS);
  const cutoff90d = new Date(t - 90 * DAY_MS);
  const cutoff365d = new Date(t - 365 * DAY_MS);

  const [
    heartbeats,
    websiteVisits,
    usageSessions,
    blockedAttempts,
    expiredPairings,
    expiredTokens,
    auditLogs,
    parentSessions,
    deviceSessions,
    aggregates,
    invitations,
    batches,
    domainAggregates,
  ] = await Promise.all([
    prisma.deviceHeartbeat.deleteMany({ where: { at: { lt: cutoff7d } } }),
    prisma.websiteVisit.deleteMany({ where: { visitedAt: { lt: cutoff30d } } }),
    prisma.appUsageSession.deleteMany({
      where: { startedAt: { lt: cutoff90d } },
    }),
    prisma.blockedAttempt.deleteMany({
      where: { occurredAt: { lt: cutoff90d } },
    }),
    prisma.devicePairing.deleteMany({ where: { expiresAt: { lt: cutoff1d } } }),
    prisma.verificationToken.deleteMany({
      where: { expiresAt: { lt: cutoff1d } },
    }),
    prisma.auditLog.deleteMany({ where: { createdAt: { lt: cutoff365d } } }),
    prisma.session.deleteMany({ where: { expiresAt: { lt: cutoff1d } } }),
    prisma.deviceSession.deleteMany({ where: { expiresAt: { lt: cutoff1d } } }),
    prisma.usageDailyAggregate.deleteMany({
      where: {
        localDate: { lt: new Date(t - 730 * DAY_MS) },
        kind: { not: "DOMAIN" },
      },
    }),
    prisma.invitation.deleteMany({ where: { expiresAt: { lt: cutoff1d } } }),
    prisma.ingestBatch.deleteMany({ where: { receivedAt: { lt: cutoff90d } } }),
    prisma.usageDailyAggregate.deleteMany({
      where: { localDate: { lt: cutoff30d }, kind: "DOMAIN" },
    }),
  ]);

  const result: RetentionResult = {
    heartbeatsDeleted: heartbeats.count,
    websiteVisitsDeleted: websiteVisits.count,
    usageSessionsDeleted: usageSessions.count,
    blockedAttemptsDeleted: blockedAttempts.count,
    expiredPairingsDeleted: expiredPairings.count,
    expiredTokensDeleted: expiredTokens.count,
    auditLogsDeleted: auditLogs.count,
    expiredSessionsDeleted: parentSessions.count + deviceSessions.count,
    oldAggregatesDeleted: aggregates.count + domainAggregates.count,
    expiredInvitationsDeleted: invitations.count,
    oldBatchesDeleted: batches.count,
  };

  logger.info(result, "Retention cleanup job completed");
  return result;
}
