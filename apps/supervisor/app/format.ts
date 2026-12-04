const pad = (n: number) => String(n).padStart(2, "0");

/** ISO instant → `JJ/MM/AAAA HH:mm` in the phone's local time. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Time elapsed since `iso`: `45 min`, `3 h 05`, `1 j 6 h`. */
export function formatDuration(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ${pad(minutes % 60)}`;
  return `${Math.floor(minutes / (24 * 60))} j ${Math.floor((minutes % (24 * 60)) / 60)} h`;
}

/** Duration between two instants, same format. */
export function formatSpan(fromIso: string, toIso: string): string {
  return formatDuration(fromIso, Date.parse(toIso));
}

/** ISO instant → `HH:mm` in the phone's local time. */
export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ISO instant → `JJ/MM/AAAA`. */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
