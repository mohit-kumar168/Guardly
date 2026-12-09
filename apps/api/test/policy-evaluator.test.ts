import { describe, it, expect } from "bun:test";
import {
  evaluateApp,
  type UsageSnapshot,
} from "../src/modules/policy/evaluator";
import type { PolicyDocument } from "../src/modules/policy/policy.types";

const basePolicy: PolicyDocument = {
  schemaVersion: 1,
  childId: "0190f7c2-6e3a-7c11-9d6b-4a2f9f0c1b11",
  version: 1,
  issuedAt: "2026-12-03T10:00:00.000Z",
  timezone: "UTC",
  timezoneMode: "fixed",
  dayResetTime: "00:00",
  screenTime: {
    dailyLimitMinutes: { DEFAULT: 120, SAT: 180 },
    countedCategories: "ALL_EXCEPT_ALLOWLIST",
  },
  apps: {
    mode: "DENYLIST",
    rules: [
      { app: { androidPackage: "com.blocked.app" }, action: "BLOCK" },
      {
        app: { androidPackage: "com.limited.game" },
        action: "LIMIT",
        dailyLimitMinutes: 30,
      },
    ],
    categoryRules: [
      { category: "SOCIAL", action: "LIMIT", dailyLimitMinutes: 45 },
    ],
    alwaysAllowed: [{ androidPackage: "com.android.dialer" }],
  },
  web: {
    mode: "DENYLIST",
    blockedDomains: [],
    allowedDomains: [],
    blockedCategories: [],
    safeSearch: true,
  },
  schedules: [
    {
      id: "bedtime",
      name: "Bedtime",
      kind: "BEDTIME",
      days: ["THU"],
      start: "21:30",
      end: "06:30",
      effect: "BLOCK_ALL_EXCEPT_ALLOWED",
      enabled: true,
    },
  ],
  exceptions: [],
  tamperResponse: {
    onPermissionLoss: "NOTIFY",
    onClockChange: "NOTIFY",
    staleAfterHours: 6,
    failMode: "KEEP_LAST",
  },
};

const emptyUsage: UsageSnapshot = {
  totalSecondsToday: 0,
  appSecondsToday: {},
};

describe("Policy EnforcementEngine evaluator (golden rules)", () => {
  it("enforces emergency lock over alwaysAllowed and exceptions", () => {
    const locked: PolicyDocument = {
      ...basePolicy,
      emergency: { lock: true, until: "2026-12-03T18:00:00.000Z" },
    };
    const res = evaluateApp(
      locked,
      new Date("2026-12-03T12:00:00.000Z"),
      emptyUsage,
      "com.android.dialer",
    );
    expect(res).toEqual({
      allow: false,
      reason: "EMERGENCY",
      unblocksAt: "2026-12-03T18:00:00.000Z",
    });
  });

  it("allows alwaysAllowed apps during active schedules and daily limits", () => {
    const res = evaluateApp(
      basePolicy,
      new Date("2026-12-03T22:00:00.000Z"), // Thursday 22:00 -> bedtime active
      { totalSecondsToday: 99999, appSecondsToday: {} },
      "com.android.dialer",
    );
    expect(res).toEqual({ allow: true });
  });

  it("enforces cross-midnight schedule on next morning and lifts via LIFT_SCHEDULE", () => {
    // 2026-12-04 is Friday 05:30 UTC (still inside Thursday 21:30 -> 06:30 bedtime)
    const fridayMorning = new Date("2026-12-04T05:30:00.000Z");
    expect(
      evaluateApp(basePolicy, fridayMorning, emptyUsage, "com.other.app"),
    ).toEqual({
      allow: false,
      reason: "SCHEDULE",
      ruleId: "bedtime",
    });

    const lifted: PolicyDocument = {
      ...basePolicy,
      exceptions: [
        {
          id: "ex-1",
          kind: "LIFT_SCHEDULE",
          scheduleId: "bedtime",
          validFrom: "2026-12-04T05:00:00.000Z",
          validUntil: "2026-12-04T06:00:00.000Z",
          grantedBy: "0190f7c2-6e3a-7c11-9d6b-4a2f9f0c1b12",
        },
      ],
    };
    expect(
      evaluateApp(lifted, fridayMorning, emptyUsage, "com.other.app"),
    ).toEqual({
      allow: true,
    });
  });

  it("enforces per-app limit and extends with EXTEND_APP_LIMIT", () => {
    const noon = new Date("2026-12-03T12:00:00.000Z");
    const usage: UsageSnapshot = {
      totalSecondsToday: 1800,
      appSecondsToday: { "com.limited.game": 1800 },
    };

    expect(evaluateApp(basePolicy, noon, usage, "com.limited.game")).toEqual({
      allow: false,
      reason: "APP_LIMIT",
    });

    const extended: PolicyDocument = {
      ...basePolicy,
      exceptions: [
        {
          id: "ex-2",
          kind: "EXTEND_APP_LIMIT",
          app: { androidPackage: "com.limited.game" },
          extraMinutes: 15,
          validFrom: "2026-12-03T11:00:00.000Z",
          validUntil: "2026-12-03T15:00:00.000Z",
          grantedBy: "0190f7c2-6e3a-7c11-9d6b-4a2f9f0c1b12",
        },
      ],
    };
    expect(evaluateApp(extended, noon, usage, "com.limited.game")).toEqual({
      allow: true,
    });
  });

  it("enforces category limit and total daily limit", () => {
    const noon = new Date("2026-12-03T12:00:00.000Z");
    expect(
      evaluateApp(
        basePolicy,
        noon,
        {
          totalSecondsToday: 2700,
          appSecondsToday: {},
          categorySecondsToday: { SOCIAL: 2700 },
        },
        "com.instagram.android",
        "SOCIAL",
      ),
    ).toEqual({ allow: false, reason: "CATEGORY_LIMIT", ruleId: "cat:SOCIAL" });

    expect(
      evaluateApp(
        basePolicy,
        noon,
        { totalSecondsToday: 7200, appSecondsToday: {} },
        "com.any.reader",
      ),
    ).toEqual({ allow: false, reason: "DAILY_LIMIT" });
  });
});
