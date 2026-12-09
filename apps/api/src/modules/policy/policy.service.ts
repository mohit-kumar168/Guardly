import { domainSchema } from "../../utils/domain";
import { createHash, randomUUID } from "node:crypto";
import {
  ApiError,
  buildCursorPage,
  signPolicyJws,
  type CursorQuery,
} from "../../utils";
import {
  type DeliveryStatus,
  OverrideType,
} from "../../generated/prisma/enums";
import { auditService } from "../audit/audit.service";
import { notificationsService } from "../notifications/notifications.service";
import { compilePolicyForDevice } from "./compilers";
import { policyRepository } from "./policy.repository";
import {
  policyDocumentSchema,
  scheduleSchema,
  type AcknowledgePolicyInput,
  type AppRef,
  type EmergencyLockInput,
  type EmergencyState,
  type GrantExceptionInput,
  type PolicyDocument,
  type PolicyWarning,
  type TemporaryException,
  type UpdatePolicyInput,
  type WebsiteChangeInput,
} from "./policy.types";

const MAX_POLICY_DOCUMENT_BYTES = 262_144;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LOCK_OVERRIDE_MS = 24 * 60 * 60 * 1000;
const PROTECTED_ANDROID_PACKAGES = new Set([
  "com.guardly.child",
  "com.android.dialer",
]);

export function buildDefaultPolicyDocument(
  childId: string,
  overrides?: {
    version?: number;
    timezone?: string;
    timezoneMode?: string;
    dayResetTime?: string;
    dailyLimitMinutes?: number | null;
  },
  now = new Date(),
): PolicyDocument {
  return policyDocumentSchema.parse({
    schemaVersion: 1,
    childId,
    version: overrides?.version ?? 1,
    issuedAt: now.toISOString(),
    timezone: overrides?.timezone ?? "UTC",
    timezoneMode:
      overrides?.timezoneMode === "followDevice" ? "followDevice" : "fixed",
    dayResetTime: overrides?.dayResetTime ?? "00:00",
    screenTime: {
      dailyLimitMinutes:
        typeof overrides?.dailyLimitMinutes === "number"
          ? { DEFAULT: overrides.dailyLimitMinutes }
          : {},
      countedCategories: "ALL_EXCEPT_ALLOWLIST",
    },
    apps: {
      mode: "DENYLIST",
      rules: [],
      categoryRules: [],
      alwaysAllowed: [],
    },
    web: {
      mode: "DENYLIST",
      blockedDomains: [],
      allowedDomains: [],
      blockedCategories: [],
      safeSearch: false,
    },
    schedules: [],
    exceptions: [],
    tamperResponse: {
      onPermissionLoss: "NOTIFY",
      onClockChange: "NOTIFY",
      staleAfterHours: 6,
      failMode: "KEEP_LAST",
    },
  });
}

function resolvePolicyDocument(
  policy: {
    currentVersion: number;
    timezone: string;
    timezoneMode: string;
    dayResetTime: string;
    dailyLimitMinutes: number | null;
    document: unknown;
    versions?: Array<{ document: unknown }>;
    rules?: Array<{
      type: string;
      target: string;
      action: string;
      expiresAt: Date | null;
    }>;
    schedules?: Array<{
      id: string;
      name: string;
      days: number[];
      startTime: string;
      endTime: string;
      isActive: boolean;
    }>;
  },
  childId: string,
): PolicyDocument {
  const rawDoc = policy.document ?? policy.versions?.[0]?.document;
  if (rawDoc) {
    const parsed = policyDocumentSchema.safeParse(rawDoc);
    if (parsed.success) {
      return parsed.data;
    }
    throw ApiError.conflict("Stored policy could not be validated");
  }
  const document = buildDefaultPolicyDocument(childId, {
    version: policy.currentVersion,
    timezone: policy.timezone,
    timezoneMode: policy.timezoneMode,
    dayResetTime: policy.dayResetTime,
    dailyLimitMinutes: policy.dailyLimitMinutes,
  });
  // Early installs kept rules in relational rows. Read them until the next parent publish.
  const blocked = new Map<
    string,
    { domain: string; includeSubdomains: boolean }
  >();
  const allowed = new Map<
    string,
    { domain: string; includeSubdomains: boolean }
  >();
  for (const rule of policy.rules ?? []) {
    if (rule.expiresAt && rule.expiresAt <= new Date()) continue;
    if (rule.type === "WEBSITE") {
      const domain = domainSchema.safeParse(rule.target);
      if (domain.success && rule.action === "ALLOW")
        allowed.set(domain.data, {
          domain: domain.data,
          includeSubdomains: true,
        });
      if (domain.success && rule.action === "BLOCK")
        blocked.set(domain.data, {
          domain: domain.data,
          includeSubdomains: true,
        });
    } else if (
      rule.type === "APP" &&
      (rule.action === "ALLOW" || rule.action === "BLOCK")
    ) {
      document.apps.rules.push({
        app: { androidPackage: rule.target },
        action: rule.action,
      });
    }
  }
  document.web.allowedDomains = [...allowed.values()];
  document.web.blockedDomains = [...blocked.values()].filter(
    ({ domain }) => !allowed.has(domain),
  );
  const weekdays = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  for (const schedule of policy.schedules ?? []) {
    const parsed = scheduleSchema.safeParse({
      id: schedule.id,
      name: schedule.name,
      kind: "CUSTOM",
      effect: "BLOCK_ALL_EXCEPT_ALLOWED",
      days: schedule.days.map((day) => weekdays[day]),
      start: schedule.startTime,
      end: schedule.endTime,
      enabled: schedule.isActive,
    });
    if (parsed.success) document.schedules.push(parsed.data);
  }
  return document;
}

function isProtectedApp(app?: AppRef): boolean {
  if (!app) return false;
  const androidPkg = app.androidPackage?.trim().toLowerCase();
  const catalogId = app.catalogId?.trim().toLowerCase();
  return (
    (androidPkg !== undefined && PROTECTED_ANDROID_PACKAGES.has(androidPkg)) ||
    (catalogId !== undefined && PROTECTED_ANDROID_PACKAGES.has(catalogId))
  );
}

function normalizeAndValidatePolicyDocument(
  doc: PolicyDocument,
  childId: string,
  version: number,
  now = new Date(),
): PolicyDocument {
  const normalized: PolicyDocument = {
    ...doc,
    schemaVersion: 1,
    childId,
    version,
    issuedAt: now.toISOString(),
    web: {
      ...doc.web,
      blockedDomains: doc.web.blockedDomains.map((entry) => ({
        ...entry,
        domain: entry.domain.trim().toLowerCase(),
      })),
      allowedDomains: doc.web.allowedDomains.map((entry) => ({
        ...entry,
        domain: entry.domain.trim().toLowerCase(),
      })),
    },
    exceptions: doc.exceptions.map((ex) => ({
      ...ex,
      ...(ex.domain ? { domain: ex.domain.trim().toLowerCase() } : {}),
    })),
  };

  const domains = [
    ...normalized.web.blockedDomains,
    ...normalized.web.allowedDomains,
  ].map((rule) => rule.domain);
  if (new Set(domains).size !== domains.length) {
    throw ApiError.badRequest(
      "Each domain may appear only once in a policy",
      [],
      "VALIDATION_ERROR",
    );
  }

  const serializedBytes = Buffer.byteLength(JSON.stringify(normalized), "utf8");
  if (serializedBytes >= MAX_POLICY_DOCUMENT_BYTES) {
    throw ApiError.badRequest(
      `Policy document serialized size (${serializedBytes} bytes) must be less than ${MAX_POLICY_DOCUMENT_BYTES} bytes`,
      [],
      "POLICY_TOO_LARGE",
    );
  }

  const seenScheduleIds = new Set<string>();
  for (const schedule of normalized.schedules) {
    if (seenScheduleIds.has(schedule.id)) {
      throw ApiError.badRequest(
        `Duplicate schedule id: ${schedule.id}`,
        [],
        "VALIDATION_ERROR",
      );
    }
    seenScheduleIds.add(schedule.id);

    if (
      schedule.effect === "BLOCK_APPS" &&
      schedule.targets?.some(isProtectedApp)
    ) {
      throw ApiError.badRequest(
        "Protected system or Guardly apps cannot be blocked",
        [],
        "PROTECTED_APP_BLOCKED",
      );
    }
  }

  const exceptionIds = new Set<string>();
  for (const ex of normalized.exceptions) {
    const duration = Date.parse(ex.validUntil) - Date.parse(ex.validFrom);
    const targetPresent =
      (ex.kind === "EXTEND_DAILY_LIMIT" && ex.extraMinutes !== undefined) ||
      (ex.kind === "EXTEND_APP_LIMIT" &&
        ex.app &&
        ex.extraMinutes !== undefined) ||
      (ex.kind === "LIFT_SCHEDULE" &&
        ex.scheduleId &&
        seenScheduleIds.has(ex.scheduleId)) ||
      (ex.kind === "UNBLOCK_APP" && ex.app) ||
      (ex.kind === "UNBLOCK_DOMAIN" && ex.domain);
    if (
      exceptionIds.has(ex.id) ||
      duration <= 0 ||
      duration > 7 * TWENTY_FOUR_HOURS_MS ||
      !targetPresent
    ) {
      throw ApiError.badRequest(
        "Exception requires a unique ID, valid time range and matching target",
        [],
        "VALIDATION_ERROR",
      );
    }
    exceptionIds.add(ex.id);
  }

  for (const rule of normalized.apps.rules) {
    if (rule.action === "BLOCK" && isProtectedApp(rule.app)) {
      throw ApiError.badRequest(
        "Protected system or Guardly apps cannot be blocked",
        [],
        "PROTECTED_APP_BLOCKED",
      );
    }
  }

  return normalized;
}

async function ensureChildPolicy(
  childId: string,
  familyId: string,
  createdById?: string,
) {
  const existing = await policyRepository.findPolicyByChildId(
    childId,
    familyId,
  );
  if (existing) {
    return existing;
  }

  const defaultDoc = buildDefaultPolicyDocument(childId);
  try {
    return await policyRepository.createDefaultPolicy(
      familyId,
      childId,
      defaultDoc,
      createdById,
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      const refetched = await policyRepository.findPolicyByChildId(
        childId,
        familyId,
      );
      if (refetched) return refetched;
    }
    throw error;
  }
}

async function collectPolicyWarnings(
  childId: string,
  document: PolicyDocument,
): Promise<PolicyWarning[]> {
  const devices = await policyRepository.findDevicesForChild(childId);
  const warnings: PolicyWarning[] = [];

  for (const device of devices) {
    const compiled = compilePolicyForDevice(document, {
      id: device.id,
      platform: device.platform,
      enforcementTier: device.enforcementTier,
    });
    warnings.push(...compiled.warnings);
  }

  return warnings;
}

export const policyService = {
  getChildPolicy: async (childId: string, familyId: string) => {
    const policy = await ensureChildPolicy(childId, familyId);
    const document = resolvePolicyDocument(policy, childId);
    const warnings = await collectPolicyWarnings(childId, document);

    return {
      version: policy.currentVersion,
      document,
      warnings,
    };
  },

  updateChildPolicy: async (
    childId: string,
    familyId: string,
    userId: string,
    input: UpdatePolicyInput,
  ) => {
    const policy = await ensureChildPolicy(childId, familyId, userId);

    if (policy.currentVersion !== input.baseVersion) {
      throw ApiError.conflict(
        "Policy version conflict",
        [
          {
            currentVersion: policy.currentVersion,
            document: resolvePolicyDocument(policy, childId),
          },
        ],
        "POLICY_VERSION_CONFLICT",
      );
    }

    const nextVersion = input.baseVersion + 1;
    const normalizedDoc = normalizeAndValidatePolicyDocument(
      {
        ...input.document,
        exceptions: input.document.exceptions.map((exception) => ({
          ...exception,
          grantedBy: userId,
        })),
      },
      childId,
      nextVersion,
    );

    const publishResult = await policyRepository.publishNewPolicyVersion({
      policyId: policy.id,
      childId,
      baseVersion: input.baseVersion,
      nextVersion,
      document: normalizedDoc,
      createdById: userId,
      changeNote: input.changeNote,
    });

    if (publishResult.conflict) {
      throw ApiError.conflict(
        "Policy version conflict",
        [
          {
            currentVersion: publishResult.latestVersion,
            document: publishResult.latestDocument,
          },
        ],
        "POLICY_VERSION_CONFLICT",
      );
    }

    const warnings = await collectPolicyWarnings(childId, normalizedDoc);
    const devicesNotified = await notificationsService.wakeChildDevices({
      childId,
      type: "POLICY_UPDATED",
      version: nextVersion,
      priority: "normal",
    });

    await notificationsService.notifyFamilyGuardians({
      familyId,
      childId,
      type: "POLICY_UPDATED",
      title: "Policy updated",
      body: "A child policy was updated.",
      data: { childId, version: nextVersion },
      dedupeKey: `policy:${policy.id}:v${nextVersion}`,
    });

    await auditService.record({
      familyId,
      userId,
      action: "POLICY_UPDATED",
      targetType: "Policy",
      targetId: policy.id,
      details: {
        childId,
        baseVersion: input.baseVersion,
        version: nextVersion,
        changeNote: input.changeNote,
        devicesNotified,
      },
    });

    return {
      version: nextVersion,
      document: normalizedDoc,
      warnings,
      devicesNotified,
    };
  },

  async changeWebsiteRule(
    childId: string,
    familyId: string,
    userId: string,
    input: WebsiteChangeInput,
    currentDomain?: string,
  ) {
    const policy = await ensureChildPolicy(childId, familyId, userId);
    const document = resolvePolicyDocument(policy, childId);
    if (input.baseVersion !== policy.currentVersion) {
      throw ApiError.conflict(
        "Policy version conflict",
        [],
        "POLICY_VERSION_CONFLICT",
      );
    }
    const web = document.web;
    if (currentDomain) {
      const found = [...web.blockedDomains, ...web.allowedDomains].some(
        ({ domain }) => domain === currentDomain,
      );
      if (!found) throw ApiError.notFound("Website rule not found");
      web.blockedDomains = web.blockedDomains.filter(
        ({ domain }) => domain !== currentDomain,
      );
      web.allowedDomains = web.allowedDomains.filter(
        ({ domain }) => domain !== currentDomain,
      );
    }
    if ("domain" in input) {
      const target =
        input.action === "BLOCK" ? web.blockedDomains : web.allowedDomains;
      target.push({
        domain: input.domain,
        includeSubdomains: input.includeSubdomains,
      });
    }
    return policyService.updateChildPolicy(childId, familyId, userId, {
      document,
      baseVersion: input.baseVersion,
    });
  },

  listPolicyVersions: async (
    childId: string,
    familyId: string,
    query: CursorQuery,
  ) => {
    const policy = await policyRepository.findPolicyByChildId(
      childId,
      familyId,
    );
    if (!policy) {
      return buildCursorPage([], query.limit);
    }

    const rows = await policyRepository.listVersions(
      policy.id,
      query.limit,
      query.cursor,
    );
    return buildCursorPage(rows, query.limit);
  },

  getPolicyVersion: async (
    childId: string,
    familyId: string,
    version: number,
  ) => {
    const policy = await policyRepository.findPolicyByChildId(
      childId,
      familyId,
    );
    if (!policy) {
      throw ApiError.notFound("Policy version not found", [], "NOT_FOUND");
    }

    const policyVersion = await policyRepository.findVersion(
      policy.id,
      version,
    );
    if (!policyVersion) {
      throw ApiError.notFound("Policy version not found", [], "NOT_FOUND");
    }

    return {
      ...policyVersion,
      document: policyDocumentSchema.parse(policyVersion.document),
    };
  },

  grantException: async (
    childId: string,
    familyId: string,
    userId: string,
    input: GrantExceptionInput,
  ) => {
    const now = new Date();
    const validUntilDate = new Date(input.validUntil);
    const durationMs = validUntilDate.getTime() - now.getTime();

    if (durationMs <= 0) {
      throw ApiError.badRequest(
        "Exception validUntil must be in the future",
        [],
        "VALIDATION_ERROR",
      );
    }

    if (durationMs > TWENTY_FOUR_HOURS_MS && input.longGrant !== true) {
      throw ApiError.badRequest(
        "Exception duration cannot exceed 24 hours unless longGrant is true",
        [],
        "VALIDATION_ERROR",
      );
    }

    const policy = await ensureChildPolicy(childId, familyId, userId);
    const currentDoc = resolvePolicyDocument(policy, childId);
    const baseVersion = policy.currentVersion;
    const nextVersion = baseVersion + 1;

    const exception: TemporaryException = {
      id: randomUUID(),
      kind: input.kind,
      ...(input.app ? { app: input.app } : {}),
      ...(input.domain ? { domain: input.domain.trim().toLowerCase() } : {}),
      ...(input.scheduleId ? { scheduleId: input.scheduleId } : {}),
      ...(typeof input.extraMinutes === "number"
        ? { extraMinutes: input.extraMinutes }
        : {}),
      validFrom: now.toISOString(),
      validUntil: validUntilDate.toISOString(),
      grantedBy: userId,
    };

    const activeExceptions = currentDoc.exceptions.filter(
      (existing) => new Date(existing.validUntil).getTime() > now.getTime(),
    );

    const nextDoc = normalizeAndValidatePolicyDocument(
      {
        ...currentDoc,
        exceptions: [...activeExceptions, exception],
      },
      childId,
      nextVersion,
      now,
    );

    const publishResult = await policyRepository.publishNewPolicyVersion({
      policyId: policy.id,
      childId,
      baseVersion,
      nextVersion,
      document: nextDoc,
      createdById: userId,
      changeNote: `Exception granted: ${input.kind}`,
      override:
        input.extraMinutes === undefined
          ? undefined
          : {
              childId,
              createdById: userId,
              type: OverrideType.EXTRA_TIME,
              extraMinutes: input.extraMinutes,
              expiresAt: validUntilDate,
            },
    });

    if (publishResult.conflict) {
      throw ApiError.conflict(
        "Policy version conflict",
        [
          {
            currentVersion: publishResult.latestVersion,
            document: publishResult.latestDocument,
          },
        ],
        "POLICY_VERSION_CONFLICT",
      );
    }

    const devicesNotified = await notificationsService.wakeChildDevices({
      childId,
      type: "POLICY_UPDATED",
      version: nextVersion,
      priority: "high",
    });

    await notificationsService.notifyFamilyGuardians({
      familyId,
      childId,
      type: "POLICY_UPDATED",
      title: "Temporary exception granted",
      body: `A temporary ${input.kind} exception was granted.`,
      data: {
        childId,
        version: nextVersion,
        exceptionId: exception.id,
        kind: input.kind,
      },
      dedupeKey: `policy:${policy.id}:v${nextVersion}`,
    });

    await auditService.record({
      familyId,
      userId,
      action: "POLICY_EXCEPTION_GRANTED",
      targetType: "Policy",
      targetId: policy.id,
      details: {
        childId,
        version: nextVersion,
        exceptionId: exception.id,
        kind: input.kind,
        extraMinutes: input.extraMinutes,
        validUntil: exception.validUntil,
        devicesNotified,
      },
    });

    return {
      version: nextVersion,
      exception,
      document: nextDoc,
      devicesNotified,
    };
  },

  setEmergencyLock: async (
    childId: string,
    familyId: string,
    userId: string,
    input: EmergencyLockInput,
  ) => {
    const now = new Date();
    const policy = await ensureChildPolicy(childId, familyId, userId);
    const currentDoc = resolvePolicyDocument(policy, childId);
    const baseVersion = policy.currentVersion;
    const nextVersion = baseVersion + 1;

    const emergency: EmergencyState = {
      lock: input.lock,
      ...(input.lock
        ? {
            until:
              input.until ??
              new Date(now.getTime() + DEFAULT_LOCK_OVERRIDE_MS).toISOString(),
          }
        : {}),
      ...(input.message ? { message: input.message } : {}),
    };

    if (
      emergency.until &&
      (Date.parse(emergency.until) <= now.getTime() ||
        Date.parse(emergency.until) > now.getTime() + 7 * TWENTY_FOUR_HOURS_MS)
    ) {
      throw ApiError.badRequest(
        "Emergency lock must end within the next seven days",
      );
    }

    const nextDoc = normalizeAndValidatePolicyDocument(
      {
        ...currentDoc,
        emergency,
      },
      childId,
      nextVersion,
      now,
    );

    const publishResult = await policyRepository.publishNewPolicyVersion({
      policyId: policy.id,
      childId,
      baseVersion,
      nextVersion,
      document: nextDoc,
      createdById: userId,
      changeNote: input.lock
        ? "Emergency lock enabled"
        : "Emergency lock cleared",
      override: emergency.until
        ? {
            childId,
            createdById: userId,
            type: OverrideType.LOCK_NOW,
            expiresAt: new Date(emergency.until),
          }
        : undefined,
    });

    if (publishResult.conflict) {
      throw ApiError.conflict(
        "Policy version conflict",
        [
          {
            currentVersion: publishResult.latestVersion,
            document: publishResult.latestDocument,
          },
        ],
        "POLICY_VERSION_CONFLICT",
      );
    }

    const devicesNotified = await notificationsService.wakeChildDevices({
      childId,
      type: "EMERGENCY_LOCK",
      version: nextVersion,
      priority: "high",
    });

    await notificationsService.notifyFamilyGuardians({
      familyId,
      childId,
      type: "POLICY_UPDATED",
      title: input.lock ? "Emergency lock enabled" : "Emergency lock cleared",
      body: input.lock
        ? "Emergency lock was enabled for this child."
        : "Emergency lock was cleared for this child.",
      data: {
        childId,
        version: nextVersion,
        lock: input.lock,
        until: input.until,
      },
      dedupeKey: `policy:${policy.id}:v${nextVersion}`,
    });

    await auditService.record({
      familyId,
      userId,
      action: input.lock ? "EMERGENCY_LOCK_ENABLED" : "EMERGENCY_LOCK_DISABLED",
      targetType: "Policy",
      targetId: policy.id,
      details: {
        childId,
        version: nextVersion,
        lock: input.lock,
        until: input.until,
        devicesNotified,
      },
    });

    return {
      version: nextVersion,
      emergency,
      document: nextDoc,
      devicesNotified,
    };
  },

  getCompiledPolicyForDevice: async (device: {
    id: string;
    childId: string;
    platform: string;
    enforcementTier: string;
  }) => {
    const policy = await policyRepository.findPolicyForChildDevice(
      device.childId,
    );
    if (!policy?.isActive) {
      return null;
    }

    const document = resolvePolicyDocument(policy, device.childId);
    const { compiled } = compilePolicyForDevice(document, device);
    const jws = signPolicyJws(compiled);

    return {
      compiled,
      jws,
    };
  },

  fetchDevicePolicy: async (
    device: {
      id: string;
      childId: string;
      platform: string;
      enforcementTier: string;
    },
    ifNoneMatchHeader?: string,
  ) => {
    const result = await policyService.getCompiledPolicyForDevice(device);
    if (!result) {
      throw ApiError.notFound("Policy not found for device", [], "NOT_FOUND");
    }

    // Hash the signed representation so an unchanged policy can renew its offline lease.
    const etag = `"${createHash("sha256").update(result.jws).digest("base64url")}"`;
    if (
      ifNoneMatchHeader
        ?.split(",")
        .some((value) => value.trim().replace(/^W\//, "") === etag)
    ) {
      return {
        notModified: true as const,
        etag,
      };
    }

    return {
      notModified: false as const,
      etag,
      compiled: result.compiled,
      jws: result.jws,
    };
  },

  acknowledgeDevicePolicy: async (
    deviceId: string,
    input: AcknowledgePolicyInput,
  ) => {
    const appliedAt = new Date(input.appliedAt);
    if (appliedAt.getTime() > Date.now() + 300_000)
      throw ApiError.badRequest("Acknowledgement time is in the future");
    const delivery = await policyRepository.recordPolicyDelivery({
      deviceId,
      version: input.version,
      status: input.status as DeliveryStatus,
      results: input.results,
      appliedAt,
    });
    if (!delivery)
      throw ApiError.conflict("Unknown policy version", [], "CONFLICT");
    return delivery;
  },
};
