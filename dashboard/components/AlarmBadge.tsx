export function AlarmBadge({ alarm }: { alarm: boolean }) {
  if (alarm) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-status-alarm/15 px-2.5 py-1 text-xs font-medium text-status-alarm">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-status-alarm" />
        ALARM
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
