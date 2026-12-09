import type {
  PolicyDocument,
  PolicySchedule,
  TemporaryException,
  Weekday,
} from "./policy.types";
import type { AppCategoryId } from "../catalog/catalog.types";

export interface UsageSnapshot {
  totalSecondsToday: number;
  appSecondsToday: Record<string, number>;
  categorySecondsToday?: Partial<Record<AppCategoryId, number>>;
}

export type Decision =
  | { allow: true }
  | {
      allow: false;
      reason:
        | "EMERGENCY"
        | "SCHEDULE"
        | "APP_BLOCKED"
        | "APP_LIMIT"
        | "CATEGORY_LIMIT"
        | "DAILY_LIMIT"
        | "NOT_ALLOWLISTED";
      ruleId?: string;
      unblocksAt?: string;
    };

const WEEKDAY_MAP: Record<string, Weekday> = {
  Mon: "MON",
  Tue: "TUE",
  Wed: "WED",
  Thu: "THU",
  Fri: "FRI",
  Sat: "SAT",
  Sun: "SUN",
};

function getLocalClock(
  now: Date,
  timezone: string,
): { weekday: Weekday; minutesOfDay: number } {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
    const hour =
      Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return {
      weekday: WEEKDAY_MAP[weekdayStr] ?? "MON",
      minutesOfDay: hour * 60 + minute,
    };
  } catch {
    const days: Weekday[] = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    return {
      weekday: days[now.getUTCDay()] ?? "MON",
      minutesOfDay: now.getUTCHours() * 60 + now.getUTCMinutes(),
    };
  }
}

function parseHhmmMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  return Number(hStr ?? 0) * 60 + Number(mStr ?? 0);
}

function previousWeekday(day: Weekday): Weekday {
  const order: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
  const idx = order.indexOf(day);
  return order[(idx + 6) % 7] ?? "SUN";
}

function isScheduleActive(
  schedule: PolicySchedule,
  weekday: Weekday,
  minutesOfDay: number,
): boolean {
  if (!schedule.enabled) return false;
  const start = parseHhmmMinutes(schedule.start);
  const end = parseHhmmMinutes(schedule.end);

  if (end > start) {
    return (
      schedule.days.includes(weekday) &&
      minutesOfDay >= start &&
      minutesOfDay < end
    );
  }

  // Cross-midnight window (e.g. 21:30 -> 06:30)
  if (minutesOfDay >= start && schedule.days.includes(weekday)) return true;
  if (minutesOfDay < end && schedule.days.includes(previousWeekday(weekday)))
    return true;
  return false;
}

function isExceptionActive(ex: TemporaryException, nowMs: number): boolean {
  const from = Date.parse(ex.validFrom);
  const until = Date.parse(ex.validUntil);
  return (
    Number.isFinite(from) &&
    Number.isFinite(until) &&
    nowMs >= from &&
    nowMs <= until
  );
}

function matchesAppPkg(
  ref: { androidPackage?: string; catalogId?: string },
  pkg: string,
): boolean {
  return ref.androidPackage === pkg || ref.catalogId === pkg;
}

/**
 * Pure deterministic policy evaluator matching PROJECT_BLUEPRINT §6.9 precedence rules.
 */
export function evaluateApp(
  policy: PolicyDocument,
  trustedNow: Date,
  usage: UsageSnapshot,
  pkg: string,
  appCategory?: AppCategoryId,
): Decision {
  const nowMs = trustedNow.getTime();
  const activeExceptions = policy.exceptions.filter((ex) =>
    isExceptionActive(ex, nowMs),
  );

  // 1. Emergency lock (not overridable by exceptions)
  if (policy.emergency?.lock) {
    const untilMs = policy.emergency.until
      ? Date.parse(policy.emergency.until)
      : Infinity;
    if (nowMs < untilMs) {
      return {
        allow: false,
        reason: "EMERGENCY",
        unblocksAt: policy.emergency.until,
      };
    }
  }

  // 2. Always-allowed essentials
  if (policy.apps.alwaysAllowed.some((app) => matchesAppPkg(app, pkg))) {
    return { allow: true };
  }

  const { weekday, minutesOfDay } = getLocalClock(trustedNow, policy.timezone);

  // 3. Active schedules
  for (const schedule of policy.schedules) {
    if (!isScheduleActive(schedule, weekday, minutesOfDay)) continue;
    const lifted = activeExceptions.some(
      (ex) => ex.kind === "LIFT_SCHEDULE" && ex.scheduleId === schedule.id,
    );
    if (lifted) continue;

    if (
      schedule.effect === "BLOCK_ALL_EXCEPT_ALLOWED" ||
      schedule.effect === "LIMIT_APPS_TO_ALLOWLIST"
    ) {
      return { allow: false, reason: "SCHEDULE", ruleId: schedule.id };
    }
    if (
      schedule.effect === "BLOCK_APPS" &&
      (!schedule.targets || schedule.targets.some((t) => matchesAppPkg(t, pkg)))
    ) {
      return { allow: false, reason: "SCHEDULE", ruleId: schedule.id };
    }
  }

  // 4. App rules / allowlist mode
  const matchingRule = policy.apps.rules.find((r) => matchesAppPkg(r.app, pkg));
  const appUnblocked = activeExceptions.some(
    (ex) => ex.kind === "UNBLOCK_APP" && ex.app && matchesAppPkg(ex.app, pkg),
  );

  if (policy.apps.mode === "ALLOWLIST") {
    if ((!matchingRule || matchingRule.action === "BLOCK") && !appUnblocked) {
      return {
        allow: false,
        reason: matchingRule ? "APP_BLOCKED" : "NOT_ALLOWLISTED",
      };
    }
  } else if (matchingRule?.action === "BLOCK" && !appUnblocked) {
    return { allow: false, reason: "APP_BLOCKED" };
  }

  // 5. Per-app and category limits
  const appUsedSec = usage.appSecondsToday[pkg] ?? 0;
  if (
    matchingRule?.action === "LIMIT" &&
    matchingRule.dailyLimitMinutes !== undefined
  ) {
    const extraMin = activeExceptions
      .filter(
        (ex) =>
          ex.kind === "EXTEND_APP_LIMIT" &&
          ex.app &&
          matchesAppPkg(ex.app, pkg),
      )
      .reduce((acc, ex) => acc + (ex.extraMinutes ?? 0), 0);
    if (appUsedSec >= (matchingRule.dailyLimitMinutes + extraMin) * 60) {
      return { allow: false, reason: "APP_LIMIT" };
    }
  }

  if (appCategory) {
    const catRule = policy.apps.categoryRules.find(
      (r) => r.category === appCategory,
    );
    if (catRule?.action === "BLOCK" && !appUnblocked) {
      return {
        allow: false,
        reason: "APP_BLOCKED",
        ruleId: `cat:${catRule.category}`,
      };
    }
    if (
      catRule?.action === "LIMIT" &&
      catRule.dailyLimitMinutes !== undefined
    ) {
      const catUsedSec =
        usage.categorySecondsToday?.[appCategory] ?? appUsedSec;
      if (catUsedSec >= catRule.dailyLimitMinutes * 60) {
        return {
          allow: false,
          reason: "CATEGORY_LIMIT",
          ruleId: `cat:${catRule.category}`,
        };
      }
    }
  }

  // 6. Total daily screen time limit
  const baseLimitMin =
    policy.screenTime.dailyLimitMinutes[weekday] ??
    policy.screenTime.dailyLimitMinutes.DEFAULT;
  if (baseLimitMin !== undefined) {
    const extraDailyMin = activeExceptions
      .filter((ex) => ex.kind === "EXTEND_DAILY_LIMIT")
      .reduce((acc, ex) => acc + (ex.extraMinutes ?? 0), 0);
    if (usage.totalSecondsToday >= (baseLimitMin + extraDailyMin) * 60) {
      return { allow: false, reason: "DAILY_LIMIT" };
    }
  }

  return { allow: true };
}
