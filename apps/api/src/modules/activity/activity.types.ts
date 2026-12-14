import { z } from "zod";
import { AttemptKind, UsageSource } from "../../generated/prisma/enums";
import { cursorQuerySchema } from "../../utils";
import { domainSchema } from "../../utils/domain";

const timestamp = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value));
const eventId = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9_.:-]+$/i);
const appKey = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9_.-]+$/i);
export const activityBatchSchema = z
  .object({
    batchId: z.uuid(),
    deviceTime: timestamp.optional(),
    sessions: z
      .array(
        z
          .object({
            clientSessionId: eventId,
            appKey,
            startedAt: timestamp,
            endedAt: timestamp,
            durationSec: z.number().int().min(1).max(86400),
          })
          .strict(),
      )
      .max(500)
      .default([]),
    visits: z
      .array(
        z
          .object({
            clientEventId: eventId,
            domain: domainSchema,
            visitedAt: timestamp,
            source: z.enum([UsageSource.DNS, UsageSource.BROWSER_EXTENSION]),
            activeSec: z.number().int().min(0).max(86400).optional(),
            blocked: z.boolean().default(false),
          })
          .strict(),
      )
      .max(500)
      .default([]),
    blockedAttempts: z
      .array(
        z
          .object({
            clientEventId: eventId,
            kind: z.enum(AttemptKind),
            subject: z.string().max(254),
            reason: z.string().regex(/^[A-Z0-9_]{1,80}$/),
            occurredAt: timestamp,
          })
          .strict(),
      )
      .max(500)
      .default([]),
  })
  .strict()
  .refine(
    (data) =>
      data.sessions.length + data.visits.length + data.blockedAttempts.length <=
      500,
  );

const dayRange = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine(
    ({ from, to }) =>
      Date.parse(to) >= Date.parse(from) &&
      Date.parse(to) - Date.parse(from) <= 399 * 86400_000,
    "Dates must be ordered and span at most 400 days",
  );
export const usageQuerySchema = dayRange.extend({
  groupBy: z
    .enum(["day", "week", "hour", "app", "category", "domain"])
    .default("day"),
  deviceId: z.uuid().optional(),
});
export const feedQuerySchema = dayRange.extend(cursorQuerySchema.shape).extend({
  deviceId: z.uuid().optional(),
  newest: z.enum(["true"]).optional(),
  kind: z.enum(["sessions", "visits", "blockedAttempts"]).default("sessions"),
});
export type ActivityBatch = z.infer<typeof activityBatchSchema>;
export type UsageQuery = z.infer<typeof usageQuerySchema>;
export type FeedQuery = z.infer<typeof feedQuerySchema>;

export type AggregateRow = Required<
  Pick<
    import("../../generated/prisma/client").Prisma.UsageDailyAggregateUncheckedCreateInput,
    | "familyId"
    | "childId"
    | "deviceId"
    | "localDate"
    | "kind"
    | "subjectKey"
    | "source"
    | "seconds"
    | "sessionCount"
    | "blockedAttempts"
  >
>;
