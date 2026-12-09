import type {
  CompiledPolicyEnvelope,
  PolicyDocument,
  PolicyWarning,
} from "../policy.types";
import { catalogService } from "../../catalog/catalog.service";
import type { AppCategoryId } from "../../catalog/catalog.types";

const ESSENTIAL_ANDROID_PACKAGES = [
  "com.android.dialer",
  "com.google.android.dialer",
  "com.android.emergency",
  "com.guardly.child",
];

export function compileAndroidPolicy(
  doc: PolicyDocument,
  device: { id: string; enforcementTier: string },
  options: { validUntil: string; softRefreshAfter: string },
): { compiled: CompiledPolicyEnvelope; warnings: PolicyWarning[] } {
  const warnings: PolicyWarning[] = [];
  const unsupportedRules: string[] = [];

  const appRules = doc.apps.rules.flatMap((r) =>
    r.app.androidPackage
      ? [
          {
            pkg: r.app.androidPackage,
            action: r.action,
            ...(r.dailyLimitMinutes !== undefined
              ? { limitSeconds: r.dailyLimitMinutes * 60 }
              : {}),
            ...(r.schedules ? { schedules: r.schedules } : {}),
          },
        ]
      : [],
  );

  if (appRules.length < doc.apps.rules.length) {
    warnings.push({
      code: "MISSING_ANDROID_PACKAGE",
      deviceId: device.id,
      platform: "ANDROID",
      message:
        "Some app rules lack androidPackage and were skipped on Android.",
    });
  }

  const categoryLimits = doc.apps.categoryRules.map((cr) => {
    const packages = catalogService.getPackagesForCategory(
      cr.category as AppCategoryId,
    );
    return {
      category: cr.category,
      action: cr.action,
      ...(cr.dailyLimitMinutes !== undefined
        ? { limitSeconds: cr.dailyLimitMinutes * 60 }
        : {}),
      packages,
    };
  });

  const dailyLimitSeconds: Record<string, number> = {};
  for (const [k, min] of Object.entries(doc.screenTime.dailyLimitMinutes)) {
    if (typeof min === "number") {
      dailyLimitSeconds[k] = min * 60;
    }
  }

  const alwaysAllowedSet = new Set<string>(ESSENTIAL_ANDROID_PACKAGES);
  for (const ref of doc.apps.alwaysAllowed) {
    if (ref.androidPackage) alwaysAllowedSet.add(ref.androidPackage);
  }

  const categoryLists = doc.web.blockedCategories.map((categoryId) => {
    const list = catalogService.getDomainList(categoryId);
    return {
      id: categoryId,
      url: `/api/v1/catalog/domain-lists/${categoryId}?v=${list.version}`,
      sha256: list.sha256,
    };
  });

  if (
    device.enforcementTier === "STANDARD" &&
    doc.tamperResponse.onPermissionLoss === "NOTIFY_AND_LOCK"
  ) {
    unsupportedRules.push("PERMISSION_LOSS_LOCK_REQUIRES_DEVICE_OWNER");
    warnings.push({
      code: "TIER_LIMITATION",
      deviceId: device.id,
      platform: "ANDROID",
      message:
        "Standard mode detects permission loss and alerts parents; auto-lock requires Device Owner.",
    });
  }

  return {
    compiled: {
      kind: "android",
      policyVersion: doc.version,
      deviceId: device.id,
      tier: device.enforcementTier,
      validUntil: options.validUntil,
      softRefreshAfter: options.softRefreshAfter,
      timezone: doc.timezone,
      timezoneMode: doc.timezoneMode,
      dayResetTime: doc.dayResetTime,
      payload: {
        dailyLimitSeconds,
        appsMode: doc.apps.mode,
        appRules,
        categoryLimits,
        alwaysAllowed: Array.from(alwaysAllowedSet),
        schedules: doc.schedules,
        exceptions: doc.exceptions,
        emergency: doc.emergency ?? { lock: false },
        dns: {
          mode: doc.web.mode,
          blocked: doc.web.blockedDomains,
          allowed: doc.web.allowedDomains,
          categoryLists,
          safeSearch: doc.web.safeSearch,
        },
        tamperResponse: doc.tamperResponse,
      },
      unsupportedRules,
    },
    warnings,
  };
}
