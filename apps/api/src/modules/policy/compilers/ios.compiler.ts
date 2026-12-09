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
  const unsupportedRules = ["PER_APP_MINUTE_REPORTING", "RAW_BROWSING_HISTORY"];
  const warnings: PolicyWarning[] = [
    {
      code: "IOS_OPAQUE_TOKENS",
      deviceId: device.id,
      platform: "IOS",
      message:
        "iOS Screen Time enforces via opaque FamilyActivitySelection tokens without usage export.",
    },
  ];

  const shields = doc.apps.rules.flatMap((r) =>
    r.app.iosSelectionToken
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
        schedules: doc.schedules.map((s) => ({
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
