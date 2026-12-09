import { auditRepository } from "./audit.repository";
import type { ListAuditLogsQuery, RecordAuditInput } from "./audit.types";
import { logger } from "../../config/logger";
import { buildCursorPage, hashUserAgent } from "../../utils";

export const auditService = {
  record: async (input: RecordAuditInput): Promise<void> => {
    try {
      await auditRepository.createLog({
        familyId: input.familyId ?? null,
        userId: input.userId ?? null,
        actorDeviceId: input.actorDeviceId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        details: input.details,
        ipAddress: input.ipAddress,
        userAgentHash: hashUserAgent(input.userAgent),
      });
    } catch (err) {
      logger.warn(
        { err, action: input.action, familyId: input.familyId },
        "Failed to record audit log",
      );
    }
  },

  listForFamily: async (familyId: string, query: ListAuditLogsQuery) => {
    const rows = await auditRepository.findByFamily(familyId, query);
    return buildCursorPage(rows, query.limit);
  },
};
