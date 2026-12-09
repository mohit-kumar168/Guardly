import { ApiError, buildCursorPage } from "../../utils";
import { domainSchema } from "../../utils/domain";
import { notificationsService } from "../notifications/notifications.service";
import { catalogService } from "../catalog/catalog.service";
import { activityRepository as repository } from "./activity.repository";
import type {
  ActivityBatch,
  AggregateRow,
  FeedQuery,
  UsageQuery,
} from "./activity.types";

const DAY = 86400_000;
const subjectPattern = /^[a-z0-9_.:-]{1,255}$/i;

export const activityService = {
  async ingest(
    deviceId: string,
    input: ActivityBatch,
    idempotencyKey?: string,
  ) {
    if (idempotencyKey !== undefined && idempotencyKey !== input.batchId) {
      throw ApiError.badRequest("Idempotency-Key must match batchId");
    }
    const result = await repository.transaction(
      async (tx) => {
        // Serializing a device's writes makes batch replays and event deduplication atomic with aggregation.
        if (!(await repository.lockDevice(tx, deviceId)).length)
          throw ApiError.unauthorized("Device is inactive");
        const device = await repository.context(tx, deviceId);
        if (!device.child.isActive || !device.child.familyId)
          throw ApiError.unauthorized("Device is inactive");
        const previous = await repository.existingBatch(
          tx,
          deviceId,
          input.batchId,
        );
        if (previous?.responseSnapshot)
          return { response: previous.responseSnapshot };

        const now = new Date();
        const inWindow = (date: Date, days: number) =>
          date.getTime() >=
            Math.max(
              now.getTime() - days * DAY,
              (device.pairedAt?.getTime() ?? 0) - 5000,
            ) && date.getTime() <= now.getTime() + 300_000;
        const ids = {
          deviceId,
          childId: device.childId,
          familyId: device.child.familyId,
        };
        const browser = ["BROWSER", "CHROME", "EDGE", "FIREFOX"].includes(
          device.platform,
        );
        const usageEnabled =
          device.platform === "ANDROID" &&
          device.capabilities.some(({ key }) => key === "APP_USAGE_READ");
        const historyEnabled = device.capabilities.some(
          ({ key }) => key === "WEB_HISTORY",
        );
        const webEnabled = device.capabilities.some(
          ({ key }) => key === "WEB_DOMAIN_BLOCK",
        );
        const rejected: { kind: string; index: number }[] = [];

        const sessions = await repository.sessions(
          tx,
          input.sessions.flatMap((event, index) => {
            if (
              usageEnabled &&
              inWindow(event.startedAt, 30) &&
              inWindow(event.endedAt, 30) &&
              Math.floor(
                (event.endedAt.getTime() - event.startedAt.getTime()) / 1000,
              ) === event.durationSec
            ) {
              return [{ ...event, ...ids }];
            }
            rejected.push({ kind: "sessions", index });
            return [];
          }),
        );
        const visits = await repository.visits(
          tx,
          input.visits.flatMap((event, index) => {
            if (
              historyEnabled &&
              inWindow(event.visitedAt, 30) &&
              ((browser && event.source === "BROWSER_EXTENSION") ||
                (device.platform === "ANDROID" &&
                  event.source === "DNS" &&
                  !event.activeSec))
            ) {
              return [{ ...event, ...ids }];
            }
            rejected.push({ kind: "visits", index });
            return [];
          }),
        );
        const attempts = await repository.attempts(
          tx,
          input.blockedAttempts.flatMap((event, index) => {
            const domain =
              event.kind === "DOMAIN"
                ? domainSchema.safeParse(event.subject).data
                : undefined;
            const allowed =
              event.kind === "DOMAIN"
                ? webEnabled && domain
                : (device.platform === "ANDROID" ||
                    (browser && event.kind === "SCHEDULE")) &&
                  subjectPattern.test(event.subject);
            if (
              allowed &&
              inWindow(event.occurredAt, 30) &&
              device.platform !== "IOS"
            ) {
              return [{ ...event, subject: domain ?? event.subject, ...ids }];
            }
            rejected.push({ kind: "blockedAttempts", index });
            return [];
          }),
        );

        const formatter = new Intl.DateTimeFormat("sv-SE", {
          timeZone: device.child.family?.timezone ?? "UTC",
        });
        const hourFormatter = new Intl.DateTimeFormat("en-GB", {
          timeZone: device.child.family?.timezone ?? "UTC",
          hour: "2-digit",
          hourCycle: "h23",
        });
        const rows = new Map<string, AggregateRow>();
        function add(
          at: Date,
          kind: AggregateRow["kind"],
          source: AggregateRow["source"],
          subjectKey: string,
          seconds: number,
          count: number,
          blockedAttempts = 0,
        ) {
          const localDate = new Date(formatter.format(at));
          const key = JSON.stringify([localDate, kind, source, subjectKey]);
          const row = rows.get(key);
          if (row) {
            row.seconds += seconds;
            row.sessionCount += count;
            row.blockedAttempts += blockedAttempts;
          } else {
            rows.set(key, {
              ...ids,
              localDate,
              kind,
              source,
              subjectKey,
              seconds,
              sessionCount: count,
              blockedAttempts,
            });
          }
        }

        for (const session of sessions) {
          // Split on local calendar and clock changes, including midnight and DST transitions.
          const localHour = (value: number) =>
            `${formatter.format(value)} ${hourFormatter.format(value)}`;
          let start = session.startedAt.getTime();
          const end = start + session.durationSec * 1000;
          while (start < end) {
            const hour = localHour(start);
            let boundary = end;
            // A long session can end on the same local hour after a backward offset change.
            const probe = Math.min(end - 1, start + 3_600_000);
            if (localHour(probe) !== hour) {
              let low = 0;
              let high = Math.min((end - start) / 1000, 3600);
              while (high - low > 1) {
                const midpoint = Math.floor((low + high) / 2);
                if (localHour(start + midpoint * 1000) === hour) low = midpoint;
                else high = midpoint;
              }
              boundary = start + high * 1000;
            } else {
              boundary = Math.min(end, start + 3_600_000);
            }
            const seconds = (boundary - start) / 1000;
            const at = new Date(start);
            const count = Number(start === session.startedAt.getTime());
            add(at, "TOTAL", session.source, "", seconds, count);
            add(
              at,
              "TOTAL",
              session.source,
              hourFormatter.format(at),
              seconds,
              count,
            );
            add(at, "APP", session.source, session.appKey, seconds, count);
            add(
              at,
              "CATEGORY",
              session.source,
              catalogService.lookupAppCategory(session.appKey),
              seconds,
              count,
            );
            start = boundary;
          }
        }
        for (const visit of visits) {
          add(
            visit.visitedAt,
            "DOMAIN",
            visit.source,
            visit.domain,
            visit.activeSec ?? 0,
            1,
            Number(visit.blocked),
          );
        }
        for (const attempt of attempts) {
          add(
            attempt.occurredAt,
            "TOTAL",
            browser ? "BROWSER_EXTENSION" : "DEVICE_APP",
            "",
            0,
            0,
            1,
          );
        }

        const aggregates = [...rows.values()];
        // PostgreSQL limits the number of bind parameters in each statement.
        for (let offset = 0; offset < aggregates.length; offset += 1000) {
          await repository.increment(
            tx,
            aggregates.slice(offset, offset + 1000),
          );
        }
        const accepted = {
          sessions: sessions.length,
          visits: visits.length,
          blockedAttempts: attempts.length,
        };
        const duplicates =
          input.sessions.length +
          input.visits.length +
          input.blockedAttempts.length -
          rejected.length -
          sessions.length -
          visits.length -
          attempts.length;
        const response = {
          batchId: input.batchId,
          accepted,
          duplicates,
          rejected,
          serverTime: now.toISOString(),
          desiredPolicyVersion: device.desiredPolicyVersion,
        };
        await repository.saveBatch(tx, {
          deviceId,
          batchId: input.batchId,
          sessionsCount: sessions.length,
          visitsCount: visits.length,
          attemptsCount: attempts.length,
          duplicatesCount: duplicates,
          rejected,
          responseSnapshot: response,
        });
        const limitDays = [
          ...new Set(
            attempts
              .filter(({ kind }) => kind === "LIMIT")
              .map(({ occurredAt }) => formatter.format(occurredAt)),
          ),
        ];
        return { response, alert: { ...ids, limitDays } };
      },
      { timeout: 20_000 },
    );
    if (result.alert) {
      const { familyId, childId, limitDays } = result.alert;
      for (const day of limitDays) {
        await notificationsService.notifyFamilyGuardians({
          familyId,
          childId,
          type: "SCREEN_TIME_LIMIT_REACHED",
          title: "Screen-time limit reached",
          body: "A paired device reported a blocked attempt after a screen-time limit.",
          data: { deviceId },
          dedupeKey: `limit:${childId}:${day}`,
        });
      }
    }
    return result.response;
  },

  async usage(familyId: string, childId: string, query: UsageQuery) {
    const rows = await repository.usage(familyId, childId, query);
    if (rows.length > 10000)
      throw ApiError.badRequest("Narrow the report date range");
    const series = new Map<
      string,
      { key: string; seconds: number; events: number; blockedAttempts: number }
    >();
    for (const row of rows) {
      const date = row.localDate;
      if (query.groupBy === "week")
        date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
      const day = date.toISOString().slice(0, 10);
      const key =
        query.groupBy === "hour"
          ? `${day}T${row.subjectKey}:00`
          : row.subjectKey || day;
      const item = series.get(key) ?? {
        key,
        seconds: 0,
        events: 0,
        blockedAttempts: 0,
      };
      item.seconds += row._sum.seconds ?? 0;
      item.events += row._sum.sessionCount ?? 0;
      item.blockedAttempts += row._sum.blockedAttempts ?? 0;
      series.set(key, item);
    }
    return { groupBy: query.groupBy, series: [...series.values()] };
  },

  async feed(familyId: string, childId: string, query: FeedQuery) {
    const rows = await repository.feed(familyId, childId, query);
    return buildCursorPage<(typeof rows)[number]>(rows, query.limit);
  },

  async apps(familyId: string, childId: string) {
    const rows = await repository.apps(familyId, childId);
    return [
      ...new Map(
        rows.map(({ appId, label }) => [
          appId,
          { appId, label, category: catalogService.lookupAppCategory(appId) },
        ]),
      ).values(),
    ];
  },
};
