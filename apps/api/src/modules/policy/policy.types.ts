import type { Prisma } from "../../generated/prisma/client";
import type {
  DeliveryStatus,
  OverrideType,
} from "../../generated/prisma/enums";
import { z } from "zod";
import { timezoneSchema } from "../../utils/timezone";
import { domainSchema } from "../../utils/domain";
import { cursorQuerySchema } from "../../utils";

export const weekdaySchema = z.enum([
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
  "SUN",
]);
export type Weekday = z.infer<typeof weekdaySchema>;

export const hhmmSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be in HH:mm 24-hour format");
export type HHmm = z.infer<typeof hhmmSchema>;

export const webCategoryIdSchema = z.enum([
  "ADULT",
  "GAMBLING",
  "MALWARE",
  "SOCIAL",
  "GAMES",
  "STREAMING",
  "DRUGS",
  "VIOLENCE",
]);
export type WebCategoryId = z.infer<typeof webCategoryIdSchema>;

export const appRefSchema = z
  .object({
    catalogId: z.string().min(1).max(120).optional(),
    androidPackage: z.string().min(1).max(200).optional(),
    iosSelectionToken: z.string().min(1).max(2048).optional(),
    label: z.string().min(1).max(120).optional(),
  })
  .refine(
    (v) => Boolean(v.catalogId || v.androidPackage || v.iosSelectionToken),
    "AppRef must identify an app via catalogId, androidPackage, or iosSelectionToken",
  );
export type AppRef = z.infer<typeof appRefSchema>;

export const appRuleSchema = z
  .object({
    app: appRefSchema,
    action: z.enum(["BLOCK", "LIMIT", "ALLOW"]),
    dailyLimitMinutes: z.number().int().min(1).max(1440).optional(),
    schedules: z.array(z.string().min(1).max(80)).max(20).optional(),
  })
  .refine(
    (r) => r.action !== "LIMIT" || typeof r.dailyLimitMinutes === "number",
    "LIMIT rules must specify dailyLimitMinutes",
  );
export type AppRule = z.infer<typeof appRuleSchema>;

export const categoryRuleSchema = z
  .object({
    category: z.string().min(1).max(40),
    action: z.enum(["BLOCK", "LIMIT"]),
    dailyLimitMinutes: z.number().int().min(1).max(1440).optional(),
  })
  .refine(
    (r) => r.action !== "LIMIT" || typeof r.dailyLimitMinutes === "number",
    "Category LIMIT rules must specify dailyLimitMinutes",
  );
export type CategoryRule = z.infer<typeof categoryRuleSchema>;

export const domainRuleSchema = z.object({
  domain: domainSchema,
  includeSubdomains: z.boolean().default(true),
});
export type DomainRule = z.infer<typeof domainRuleSchema>;

export const scheduleSchema = z
  .object({
    id: z.string().min(1).max(80),
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["BEDTIME", "SCHOOL", "CUSTOM"]),
    days: z.array(weekdaySchema).min(1).max(7),
    start: hhmmSchema,
    end: hhmmSchema,
    effect: z.enum([
      "BLOCK_ALL_EXCEPT_ALLOWED",
      "BLOCK_APPS",
      "BLOCK_WEB",
      "LIMIT_APPS_TO_ALLOWLIST",
    ]),
    targets: z.array(appRefSchema).max(200).optional(),
    enabled: z.boolean().default(true),
  })
  .refine((s) => s.start !== s.end, "Schedule start and end must differ");
export type PolicySchedule = z.infer<typeof scheduleSchema>;

export const temporaryExceptionSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum([
    "EXTEND_DAILY_LIMIT",
    "EXTEND_APP_LIMIT",
    "LIFT_SCHEDULE",
    "UNBLOCK_APP",
    "UNBLOCK_DOMAIN",
  ]),
  app: appRefSchema.optional(),
  domain: domainSchema.optional(),
  scheduleId: z.string().min(1).max(80).optional(),
  extraMinutes: z.number().int().min(1).max(720).optional(),
  validFrom: z.string().datetime(),
  validUntil: z.string().datetime(),
  grantedBy: z.string().uuid(),
});
export type TemporaryException = z.infer<typeof temporaryExceptionSchema>;

export const emergencyStateSchema = z.object({
  lock: z.boolean(),
  until: z.string().datetime().optional(),
  message: z.string().trim().max(300).optional(),
});
export type EmergencyState = z.infer<typeof emergencyStateSchema>;

const dailyMinutesSchema = z.number().int().min(0).max(1440);
const dailyLimitMapSchema = z
  .object({
    DEFAULT: dailyMinutesSchema,
    MON: dailyMinutesSchema,
    TUE: dailyMinutesSchema,
    WED: dailyMinutesSchema,
    THU: dailyMinutesSchema,
    FRI: dailyMinutesSchema,
    SAT: dailyMinutesSchema,
    SUN: dailyMinutesSchema,
  })
  .partial();

export const policyDocumentSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  childId: z.string().uuid(),
  version: z.number().int().min(1),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime().optional(),
  timezone: timezoneSchema.default("UTC"),
  timezoneMode: z.enum(["fixed", "followDevice"]).default("fixed"),
  dayResetTime: hhmmSchema.default("00:00"),
  screenTime: z.object({
    dailyLimitMinutes: dailyLimitMapSchema.default({}),
    countedCategories: z
      .literal("ALL_EXCEPT_ALLOWLIST")
      .default("ALL_EXCEPT_ALLOWLIST"),
  }),
  apps: z.object({
    mode: z.enum(["DENYLIST", "ALLOWLIST"]).default("DENYLIST"),
    rules: z.array(appRuleSchema).max(500).default([]),
    categoryRules: z.array(categoryRuleSchema).max(50).default([]),
    alwaysAllowed: z.array(appRefSchema).max(100).default([]),
  }),
  web: z.object({
    mode: z.enum(["DENYLIST", "ALLOWLIST"]).default("DENYLIST"),
    blockedDomains: z.array(domainRuleSchema).max(5000).default([]),
    allowedDomains: z.array(domainRuleSchema).max(5000).default([]),
    blockedCategories: z
      .array(webCategoryIdSchema)
      .max(20)
      .default([])
      .transform((ids) => ids.filter((id) => id !== "ADULT")),
    safeSearch: z.boolean().default(false),
  }),
  schedules: z.array(scheduleSchema).max(50).default([]),
  exceptions: z.array(temporaryExceptionSchema).max(100).default([]),
  emergency: emergencyStateSchema.optional(),
  tamperResponse: z
    .object({
      onPermissionLoss: z.enum(["NOTIFY", "NOTIFY_AND_LOCK"]).default("NOTIFY"),
      onClockChange: z.enum(["NOTIFY", "NOTIFY_AND_LOCK"]).default("NOTIFY"),
      staleAfterHours: z.number().int().min(1).max(168).default(6),
      failMode: z
        .enum(["KEEP_LAST", "RESTRICT_AFTER_DAYS"])
        .default("KEEP_LAST"),
      restrictAfterDays: z.number().int().min(1).max(30).optional(),
    })
    .default({
      onPermissionLoss: "NOTIFY",
      onClockChange: "NOTIFY",
      staleAfterHours: 6,
      failMode: "KEEP_LAST",
    }),
});
export type PolicyDocument = z.infer<typeof policyDocumentSchema>;

export const childIdParamSchema = z.object({
  childId: z.string().uuid(),
});

export const childPolicyVersionParamSchema = z.object({
  childId: z.string().uuid(),
  version: z.coerce.number().int().min(1),
});

export const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid(),
});

export const policyVersionsQuerySchema = cursorQuerySchema;

export const updatePolicyBodySchema = z.object({
  baseVersion: z.number().int().min(1),
  document: policyDocumentSchema,
  changeNote: z.string().trim().max(300).optional(),
});
export type UpdatePolicyInput = z.infer<typeof updatePolicyBodySchema>;

export const grantExceptionBodySchema = z.object({
  kind: z.enum([
    "EXTEND_DAILY_LIMIT",
    "EXTEND_APP_LIMIT",
    "LIFT_SCHEDULE",
    "UNBLOCK_APP",
    "UNBLOCK_DOMAIN",
  ]),
  extraMinutes: z.number().int().min(1).max(720).optional(),
  app: appRefSchema.optional(),
  domain: domainSchema.optional(),
  scheduleId: z.string().min(1).max(80).optional(),
  validUntil: z.string().datetime(),
  longGrant: z.boolean().optional(),
});
export type GrantExceptionInput = z.infer<typeof grantExceptionBodySchema>;

export const emergencyLockBodySchema = z.object({
  lock: z.boolean(),
  until: z.string().datetime().optional(),
  message: z.string().trim().max(300).optional(),
});
export type EmergencyLockInput = z.infer<typeof emergencyLockBodySchema>;

export const acknowledgePolicyBodySchema = z.object({
  version: z.number().int().min(1),
  status: z.enum(["APPLIED", "PARTIAL", "FAILED", "SKIPPED_UNSUPPORTED"]),
  results: z
    .array(
      z.object({
        capability: z.string().min(1).max(80),
        status: z.enum(["APPLIED", "PARTIAL", "FAILED", "SKIPPED_UNSUPPORTED"]),
        reasonCode: z.string().max(120).optional(),
      }),
    )
    .max(50)
    .default([]),
  appliedAt: z.string().datetime(),
});
export type AcknowledgePolicyInput = z.infer<
  typeof acknowledgePolicyBodySchema
>;

export interface PolicyWarning {
  code: string;
  deviceId?: string;
  platform?: string;
  message: string;
}

export interface CompiledPolicyEnvelope {
  kind: "android" | "ios" | "browser";
  policyVersion: number;
  deviceId: string;
  tier: string;
  validUntil: string;
  softRefreshAfter: string;
  timezone: string;
  timezoneMode: "fixed" | "followDevice";
  dayResetTime: HHmm;
  payload: Record<string, unknown>;
  unsupportedRules: string[];
}

export const websiteRuleParams = childIdParamSchema.extend({
  domain: domainSchema,
});
export const websiteRuleDelete = z
  .object({ baseVersion: z.number().int().positive() })
  .strict();
export const websiteRuleWrite = domainRuleSchema
  .extend({
    baseVersion: z.number().int().positive(),
    action: z.enum(["BLOCK", "ALLOW"]).default("BLOCK"),
  })
  .strict();
export type WebsiteChangeInput =
  z.infer<typeof websiteRuleWrite> | z.infer<typeof websiteRuleDelete>;

export interface PublishPolicyVersionInput {
  policyId: string;
  childId: string;
  baseVersion: number;
  nextVersion: number;
  document: PolicyDocument;
  createdById?: string;
  changeNote?: string;
  override?: CreateOverrideInput;
}

export interface CreateOverrideInput {
  childId: string;
  createdById?: string | null;
  type: OverrideType;
  extraMinutes?: number | null;
  expiresAt: Date;
}

export interface RecordPolicyDeliveryInput {
  deviceId: string;
  version: number;
  status: DeliveryStatus;
  results?: Prisma.InputJsonValue;
  appliedAt?: Date | null;
}
