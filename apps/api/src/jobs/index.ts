import { logger } from "../config/logger";
import { runStaleDevicesJob } from "./staleDevices.job";
import { runRetentionJob } from "./retention.job";

let staleInterval: ReturnType<typeof setInterval> | null = null;
let retentionInterval: ReturnType<typeof setInterval> | null = null;

export function startBackgroundJobs(): void {
  if (staleInterval || retentionInterval) return;

  // Check offline devices every 5 minutes
  staleInterval = setInterval(
    () => {
      runStaleDevicesJob().catch((err) => {
        logger.error({ err }, "Stale devices job failed");
      });
    },
    5 * 60 * 1000,
  );
  staleInterval.unref();

  // Run retention purge every 24 hours
  retentionInterval = setInterval(
    () => {
      runRetentionJob().catch((err) => {
        logger.error({ err }, "Retention job failed");
      });
    },
    24 * 60 * 60 * 1000,
  );
  retentionInterval.unref();

  logger.info("Background jobs scheduled");
}

export function stopBackgroundJobs(): void {
  if (staleInterval) {
    clearInterval(staleInterval);
    staleInterval = null;
  }
  if (retentionInterval) {
    clearInterval(retentionInterval);
    retentionInterval = null;
  }
}

export { runStaleDevicesJob, runRetentionJob };
