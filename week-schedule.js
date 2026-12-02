// Treat these as calendar dates so adding a day stays independent of local DST.
export function addCalendarDays(date, number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + number);
  return day.toISOString().split('T')[0];
}

export function getWeekStart(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addCalendarDays(date, -((weekday + 6) % 7));
}

export function getWeekSchedule(rows, weekStart, unassignedOnly = false) {
  const dated = [];
  const undated = [];
  const weekStartTime = Date.parse(`${weekStart}T00:00:00Z`);
  const weekEndTime = Date.parse(`${addCalendarDays(weekStart, 7)}T00:00:00Z`);
  rows.forEach((record, index) => {
    const [, officer, shift] = record;
    if (unassignedOnly && officer !== null) return;
    const entry = { record, index };
    if (!shift.start) {
      undated.push(entry);
      return;
    }

    // Compare civil times in UTC to avoid local daylight-saving adjustments.
    const start = Date.parse(`${shift.start}Z`);
    const end = Date.parse(`${shift.end}Z`);
    if (start < weekEndTime && weekStartTime < end) dated.push({ entry, start, end });
  });

  dated.sort((left, right) => left.start - right.start || left.end - right.end
    || left.entry.index - right.entry.index);

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = addCalendarDays(weekStart, index);
    const startOfDay = Date.parse(`${date}T00:00:00Z`);
    const endOfDay = Date.parse(`${addCalendarDays(date, 1)}T00:00:00Z`);
    // An end at midnight belongs only to the preceding day.
    const shifts = dated
      .filter(({ start, end }) => start < endOfDay && startOfDay < end)
      .map(({ entry }) => entry);
    return { date, shifts };
  });

  return { days, undated };
}
