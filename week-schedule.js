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

export function getStaffingCoverage(days, sites, officers) {
  const siteNames = new Map(sites.map(site => [site.id, site.values[0]]));
  const unresolvedOfficers = new Set(officers.filter(officer => officer.unresolved).map(officer => officer.id));

  return days.flatMap(({ date, shifts }) => {
    const bySite = new Map();
    for (const { record: [site, officer] } of shifts) {
      let counts = bySite.get(site.id);
      if (!counts) {
        counts = {
          date,
          siteId: site.id,
          siteName: siteNames.get(site.id) || site.label,
          assigned: 0,
          unassigned: 0,
          unresolved: 0,
        };
        bySite.set(site.id, counts);
      }

      if (officer === null) counts.unassigned += 1;
      else if (unresolvedOfficers.has(officer.id)) counts.unresolved += 1;
      else counts.assigned += 1;
    }

    return [...bySite.values()].sort((left, right) => left.siteName.localeCompare(right.siteName, 'en')
      || left.siteId.localeCompare(right.siteId, 'en'));
  });
}
