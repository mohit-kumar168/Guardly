import type {
  CompiledPolicyEnvelope,
  PolicyDocument,
  PolicyWarning,
} from "../policy.types";

export function compileIosPolicy(
  doc: PolicyDocument,
  device: { id: string; enforcementTier: string },
  options: { validUntil: string; softRefreshAfter: string },
): { compiled: CompiledPolicyEnvelope; warnings: PolicyWarning[] } {
  const unsupportedRules: string[] = [];
  const warnings: PolicyWarning[] = [
    {
      code: "IOS_OPAQUE_TOKENS",
      deviceId: device.id,
      platform: "IOS",
      message:
        "iOS Screen Time enforces via opaque FamilyActivitySelection tokens without usage export.",
    },
  ];

  if (doc.apps.rules.some((rule) => !rule.app.iosSelectionToken || rule.schedules?.length) ||
      doc.apps.categoryRules.length || doc.apps.mode === "ALLOWLIST") unsupportedRules.push("IOS_UNSUPPORTED_APP_RULE");
  if (doc.web.safeSearch || doc.web.blockedCategories.length ||
      [...doc.web.blockedDomains, ...doc.web.allowedDomains].some(rule => rule.includeSubdomains)) {
    unsupportedRules.push("IOS_ADVANCED_WEB_RULE");
  }
  if (doc.exceptions.length || doc.emergency?.lock) unsupportedRules.push("IOS_OVERRIDE_UNSUPPORTED");
  if (doc.schedules.some(schedule => schedule.enabled && schedule.effect !== "BLOCK_WEB")) {
    unsupportedRules.push("IOS_APP_SCHEDULE_UNSUPPORTED");
  }

  const shields = doc.apps.rules.flatMap((r) =>
    r.app.iosSelectionToken && !r.schedules?.length
      ? [
          {
            selectionToken: r.app.iosSelectionToken,
            action: r.action,
            dailyLimitMinutes: r.dailyLimitMinutes,
          },
        ]
      : [],
  );

  if (doc.apps.rules.some((r) => !r.app.iosSelectionToken)) {
    warnings.push({
      code: "MISSING_IOS_SELECTION_TOKEN",
      deviceId: device.id,
      platform: "IOS",
      message:
        "Some app rules lack iosSelectionToken and cannot be shielded on iOS.",
    });
  }

  return {
    compiled: {
      kind: "ios",
      policyVersion: doc.version,
      deviceId: device.id,
      tier: device.enforcementTier,
      validUntil: options.validUntil,
      softRefreshAfter: options.softRefreshAfter,
      timezone: doc.timezone,
      timezoneMode: doc.timezoneMode,
      dayResetTime: doc.dayResetTime,
      payload: {
        shields,
        dailyLimitMinutes: doc.screenTime.dailyLimitMinutes,
        schedules: doc.schedules.filter((s) => s.effect === "BLOCK_WEB").map((s) => ({
          id: s.id,
          name: s.name,
          days: s.days,
          start: s.start,
          end: s.end,
          enabled: s.enabled,
        })),
        web: {
          mode: doc.web.mode,
          blockedDomains: doc.web.blockedDomains.map((d) => d.domain),
          allowedDomains: doc.web.allowedDomains.map((d) => d.domain),
        },
        emergency: doc.emergency ?? { lock: false },
      },
      unsupportedRules,
    },
    warnings,
  };
}
