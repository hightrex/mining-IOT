import type { AuditEvent } from "@/types/sensor";

const COOLDOWN_MS = 60_000; // avoid spamming external channels every 5s poll
const lastSentAt = new Map<string, number>();

/**
 * Dispatches optional external notifications (webhook or Telegram) when an
 * alarm triggers. Safe no-op if credentials aren't configured in .env.local.
 */
export async function dispatchExternalAlerts(events: AuditEvent[]): Promise<void> {
  const alertEvents = events.filter(
    (e) => e.eventType === "alarm_triggered" || e.eventType === "device_offline"
  );
  if (alertEvents.length === 0) return;

  const webhookUrl = process.env.ALERT_WEBHOOK_URL?.trim();
  const tgToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const tgChatId = process.env.TELEGRAM_CHAT_ID?.trim();

  if (!webhookUrl && (!tgToken || !tgChatId)) return;

  const now = Date.now();
  const dueEvents = alertEvents.filter((ev) => {
    const key = `${ev.deviceId}:${ev.eventType}:${ev.sensorType ?? "system"}`;
    const prev = lastSentAt.get(key) ?? 0;
    if (now - prev < COOLDOWN_MS) return false;
    lastSentAt.set(key, now);
    return true;
  });

  if (dueEvents.length === 0) return;

  const summaryText = dueEvents
    .map((e) => `[MINE ALARM] ${e.deviceId}: ${e.message}`)
    .join("\n");

  const tasks: Promise<unknown>[] = [];

  if (webhookUrl) {
    tasks.push(
      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: summaryText,
          events: dueEvents,
        }),
      }).catch((err) => {
        console.error("Webhook alert failed:", err);
      })
    );
  }

  if (tgToken && tgChatId) {
    tasks.push(
      fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: tgChatId,
          text: summaryText,
        }),
      }).catch((err) => {
        console.error("Telegram alert failed:", err);
      })
    );
  }

  await Promise.allSettled(tasks);
}
