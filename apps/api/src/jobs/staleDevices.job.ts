import { prisma } from "../db/prisma";
import { notificationsService } from "../modules/notifications/notifications.service";

const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000;

export async function runStaleDevicesJob(
  now = new Date(),
): Promise<{ markedOffline: number }> {
  const cutoff = new Date(now.getTime() - OFFLINE_THRESHOLD_MS);

  // The compare-and-set returns only transitions claimed by this worker.
  const devices = await prisma.device.updateManyAndReturn({
    where: {
      status: "ACTIVE",
      isOnline: true,
      OR: [{ lastSeenAt: { lt: cutoff } }, { lastSeenAt: null }],
    },
    data: { isOnline: false },
    select: {
      id: true,
      childId: true,
      lastSeenAt: true,
      child: { select: { familyId: true } },
    },
  });

  for (const { id, childId, lastSeenAt, child } of devices) {
    if (!child.familyId) continue;
    await notificationsService.notifyFamilyGuardians({
      familyId: child.familyId,
      childId,
      type: "DEVICE_OFFLINE",
      title: "Device offline",
      body: "A device missed its expected heartbeat.",
      data: { deviceId: id },
      dedupeKey: `offline:${id}:${lastSeenAt?.toISOString() ?? "never"}`,
    });
  }
  return { markedOffline: devices.length };
}
