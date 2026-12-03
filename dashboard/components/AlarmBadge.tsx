export function AlarmBadge({
  alarm,
  warn = false,
}: {
  alarm: boolean;
  warn?: boolean;
}) {
  if (alarm) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-status-alarm/15 px-2.5 py-1 text-xs font-medium text-status-alarm">
        <span className="h-1.5 w-1.5 motion-safe:animate-pulse rounded-full bg-status-alarm" />
        ALARM
      </span>
    );
  }

  if (warn) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-status-warn/15 px-2.5 py-1 text-xs font-medium text-status-warn">
        <span className="h-1.5 w-1.5 rounded-full bg-status-warn" />
        WARNING
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-status-ok/15 px-2.5 py-1 text-xs font-medium text-status-ok">
      <span className="h-1.5 w-1.5 rounded-full bg-status-ok" />
      NORMAL
    </span>
  );
}
