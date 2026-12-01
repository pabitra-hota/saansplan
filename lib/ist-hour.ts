const dayInDelhi = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Select the provider hour covering tomorrow's local activity time. */
export function tomorrowSlot<T extends { time: string }>(
  points: T[] | undefined,
  clock: string,
  reference: number,
): T | undefined {
  if (!Number.isFinite(reference) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))
    return;
  const day = dayInDelhi.format(reference + 86400000);
  const target = Date.parse(day + "T" + clock + ":00+05:30");
  return points?.find((p) => {
    const start = Date.parse(p.time);
    return start <= target && target < start + 3600000;
  });
}

/** Local wall-clock key used by both the calendar and the conditions API. */
export function istHourKey(stamp: number) {
  return new Date(stamp + 330 * 60000).toISOString().slice(0, 13);
}

export function parseIstHour(key: string) {
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3])$/.test(key)) return NaN;
  const stamp = Date.parse(key + ":00:00+05:30");
  return Number.isFinite(stamp) && istHourKey(stamp) === key ? stamp : NaN;
}
