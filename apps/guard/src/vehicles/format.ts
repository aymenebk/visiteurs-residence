// Display helpers for vehicles and visits (002:T023). Bloc and Apartment are shown on two digits
// like the residence signs (CDC §10: Blocs 01–11, Apartments 01–42).

const pad = (n: number) => String(n).padStart(2, "0");

export const twoDigits = pad;

/** « 03/12/2026 19:37 » in the phone's time zone. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
