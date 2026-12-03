import { dispatchExternalAlerts } from "@/lib/alerts";
import { pruneOldTelemetry, sweepOfflineDevices } from "@/lib/db";
import { readingBus } from "@/lib/eventBus";

const SWEEP_INTERVAL_MS = 15_000;
const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000; // every 6 hours

const globalForSweep = globalThis as unknown as {
  offlineSweepTimer?: NodeJS.Timeout;
  lastPruneAtMs?: number;
};

export function runOfflineSweep(nowMs = Date.now()): number {
  const transitions = sweepOfflineDevices(nowMs);
  for (const { device, event } of transitions) {
    readingBus.publish({
      type: "telemetry",
      device,
      readings: [],
      events: [event],
    });
  }
  if (transitions.length > 0) {
    void dispatchExternalAlerts(transitions.map((t) => t.event));
  }

  if (
    globalForSweep.lastPruneAtMs === undefined ||
    nowMs - globalForSweep.lastPruneAtMs >= PRUNE_INTERVAL_MS
  ) {
    globalForSweep.lastPruneAtMs = nowMs;
    const pruned = pruneOldTelemetry();
    if (pruned.deletedReadings > 0 || pruned.deletedEvents > 0) {
      console.log(
        `SQLite retention pruned ${pruned.deletedReadings} readings and ${pruned.deletedEvents} events.`
      );
    }
  }

  return transitions.length;
}

export function ensureOfflineMonitorStarted(): void {
  if (globalForSweep.offlineSweepTimer) return;
  const timer = setInterval(() => {
    try {
      runOfflineSweep();
    } catch (err) {
      console.error("Offline sweep error:", err);
    }
  }, SWEEP_INTERVAL_MS);
  timer.unref();
  globalForSweep.offlineSweepTimer = timer;
}
