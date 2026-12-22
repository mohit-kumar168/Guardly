import type {
  CompiledPolicyEnvelope,
  PolicyDocument,
  PolicyWarning,
} from "../policy.types";
import { catalogService } from "../../catalog/catalog.service";

export function compileBrowserPolicy(
  doc: PolicyDocument,
  device: { id: string; enforcementTier: string },
  options: { validUntil: string; softRefreshAfter: string },
): { compiled: CompiledPolicyEnvelope; warnings: PolicyWarning[] } {
  const unsupportedRules: string[] = [];
  const warnings: PolicyWarning[] = [];

  if (doc.apps.rules.length > 0 || doc.apps.categoryRules.length > 0) {
    unsupportedRules.push("NATIVE_APP_BLOCKING_UNSUPPORTED_IN_BROWSER");
    warnings.push({
      code: "BROWSER_NO_APP_BLOCKING",
      deviceId: device.id,
      platform: "BROWSER",
      message:
        "Browser extension enforces web domain rules and schedules only, not native desktop apps.",
    });
  }

  let ruleId = 1;
  const dnrRules: Array<{
    id: number;
    priority: number;
    action: { type: "block" | "allow" };
    condition: {
      requestDomains?: string[];
      regexFilter?: string;
      resourceTypes: string[];
    };
  }> = [];

  for (const allowed of doc.web.allowedDomains) {
    dnrRules.push({
      id: ruleId++,
      priority: 100,
      action: { type: "allow" },
      condition: {
        ...(allowed.includeSubdomains
          ? { requestDomains: [allowed.domain] }
          : {
              regexFilter: `^https?://${allowed.domain.replaceAll(".", "[.]")}(:[0-9]+)?([/?#]|$)`,
            }),
        resourceTypes: ["main_frame", "sub_frame", "xmlhttprequest"],
      },
    });
  }

  for (const blocked of doc.web.blockedDomains) {
    dnrRules.push({
      id: ruleId++,
      priority: 50,
      action: { type: "block" },
      condition: {
        ...(blocked.includeSubdomains
          ? { requestDomains: [blocked.domain] }
          : {
              regexFilter: `^https?://${blocked.domain.replaceAll(".", "[.]")}(:[0-9]+)?([/?#]|$)`,
            }),
        resourceTypes: ["main_frame", "sub_frame"],
      },
    });
  }

  const categoryLists = doc.web.blockedCategories.map((categoryId) => {
    const list = catalogService.getDomainList(categoryId);
    return {
      id: categoryId,
      url: `/api/v1/catalog/domain-lists/${categoryId}?v=${list.version}`,
      sha256: list.sha256,
    };
  });

  return {
    compiled: {
      kind: "browser",
      policyVersion: doc.version,
      deviceId: device.id,
      tier: device.enforcementTier,
      validUntil: options.validUntil,
      softRefreshAfter: options.softRefreshAfter,
      timezone: doc.timezone,
      timezoneMode: doc.timezoneMode,
      dayResetTime: doc.dayResetTime,
      payload: {
        mode: doc.web.mode,
        dailyLimitMinutes: doc.screenTime.dailyLimitMinutes,
        dnrRules,
        categoryLists,
        safeSearch: doc.web.safeSearch,
        webSchedules: doc.schedules.filter(
          (s) =>
            s.effect === "BLOCK_WEB" || s.effect === "BLOCK_ALL_EXCEPT_ALLOWED",
        ),
        exceptions: doc.exceptions.filter(
          (ex) => ex.kind === "UNBLOCK_DOMAIN" || ex.kind === "LIFT_SCHEDULE" || ex.kind === "EXTEND_DAILY_LIMIT",
        ),
        emergency: doc.emergency ?? { lock: false },
      },
      unsupportedRules,
    },
    warnings,
  };
}
