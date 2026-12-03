import type { AuditEvent } from "@/types/sensor";

const COOLDOWN_MS = 60_000; // avoid spamming external channels every 5s poll
const ALERT_TIMEOUT_MS = 5000;
const lastSentAt = new Map<string, number>();

export function sanitizeAlertText(input: string): string {
  return input.replace(/[\r\n\t]+/g, " ").trim();
}

export function redactSecret(msg: string, secret?: string): string {
  if (!secret) return msg;
  return msg.split(secret).join("[REDACTED]");
}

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
  const dueKeys: string[] = [];
  const dueEvents = alertEvents.filter((ev) => {
    const key = `${ev.deviceId}:${ev.eventType}:${ev.sensorType ?? "system"}`;
    const prev = lastSentAt.get(key) ?? 0;
    if (now - prev < COOLDOWN_MS) return false;
    dueKeys.push(key);
    return true;
  });

  if (dueEvents.length === 0) return;

  const summaryText = dueEvents
    .map(
      (e) =>
        `[MINE ALARM] ${sanitizeAlertText(e.deviceId)}: ${sanitizeAlertText(e.message)}`
    )
    .join("\n");

  const tasks: Promise<boolean>[] = [];

  if (webhookUrl) {
    tasks.push(
      fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: summaryText,
          events: dueEvents,
        }),
        signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
      })
        .then((res) => {
          if (!res.ok) {
            console.error(`Webhook alert returned HTTP ${res.status}`);
            return false;
          }
          return true;
        })
        .catch((err) => {
          console.error(
            "Webhook alert failed:",
            err instanceof Error ? err.message : "network error"
          );
          return false;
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
        signal: AbortSignal.timeout(ALERT_TIMEOUT_MS),
      })
        .then((res) => {
          if (!res.ok) {
            console.error(`Telegram alert returned HTTP ${res.status}`);
            return false;
          }
          return true;
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : "network error";
          console.error("Telegram alert failed:", redactSecret(msg, tgToken));
          return false;
        })
    );
  }

  const results = await Promise.allSettled(tasks);
  const anyDelivered = results.some(
    (r) => r.status === "fulfilled" && r.value === true
  );
  if (anyDelivered) {
    for (const key of dueKeys) {
      lastSentAt.set(key, now);
    }
  }
}
