export const nowIso = () => new Date().toISOString();

/** YYYY-MM-DD in the server's local time zone. */
export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function addMinutes(date, minutes) {
  return new Date(new Date(date).getTime() + minutes * 60_000);
}

/** Readable slot such as "Tue, 16 Dec, 10:00-10:45" in the server's local time zone. */
export function formatSlot(start, end) {
  const day = new Date(start).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = (value) => new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${day}, ${time(start)}-${time(end)}`;
}

export function formatDateTime(value) {
  return new Date(value).toLocaleString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
