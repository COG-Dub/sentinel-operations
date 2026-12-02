import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addCalendarDays, getScheduleLanes, getStaffingCoverage, getWeekSchedule, getWeekStart,
  groupScheduleEntries, shiftRangeOnDate,
} from '../week-schedule.js';

const site = { id: 'site-1', label: 'Warehouse' };
const officer = { id: 'officer-2', label: 'Avery' };

function shift(start, end, assigned = officer) {
  return [site, assigned, { start, end }];
}

test('calendar arithmetic crosses month, year and daylight-saving boundaries', () => {
  assert.equal(addCalendarDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addCalendarDays('2028-03-01', -1), '2028-02-29');
  assert.equal(addCalendarDays('2028-12-31', 1), '2029-01-01');
  assert.equal(addCalendarDays('2028-03-12', 1), '2028-03-13');
  assert.equal(addCalendarDays('2028-11-05', 1), '2028-11-06');
  assert.equal(getWeekStart('2028-01-01'), '2027-12-27');
  assert.equal(getWeekStart('2028-01-02'), '2027-12-27');
  assert.equal(getWeekStart('2028-01-03'), '2028-01-03');
});

test('supports the first and last weeks with a selectable shift date', () => {
  const rows = [
    shift('0001-01-01T00:00', '0001-01-01T01:00'),
    shift('9999-12-31T22:00', '9999-12-31T23:00'),
  ];

  const first = getWeekSchedule(rows, getWeekStart('0001-01-01'));
  assert.deepEqual(first.days[0], { date: '0001-01-01', shifts: [{ record: rows[0], index: 0 }] });
  const last = getWeekSchedule(rows, getWeekStart('9999-12-31'));
  assert.deepEqual(last.days.slice(4), [
    { date: '9999-12-31', shifts: [{ record: rows[1], index: 1 }] },
    { date: '+010000-01-01', shifts: [] },
    { date: '+010000-01-02', shifts: [] },
  ]);
});

test('places overnight and multi-day shifts on each day they touch', () => {
  const rows = [
    shift('2027-12-26T22:00', '2027-12-27T06:00'),
    shift('2027-12-27T23:00', '2027-12-28T00:00'),
    shift('2027-12-29T23:00', '2027-12-31T01:00'),
    shift('2028-01-02T23:00', '2028-01-03T06:00'),
    shift('2027-12-26T16:00', '2027-12-27T00:00'),
    shift('2028-01-03T00:00', '2028-01-03T03:00'),
  ];
  const { days, undated } = getWeekSchedule(rows, '2027-12-27');

  assert.deepEqual(days.map(day => day.date), [
    '2027-12-27', '2027-12-28', '2027-12-29', '2027-12-30', '2027-12-31', '2028-01-01', '2028-01-02',
  ]);
  assert.deepEqual(days.map(day => day.shifts.map(entry => entry.index)), [
    [0, 1], [], [2], [2], [2], [], [3],
  ]);
  assert.deepEqual(undated, []);
});

test('sorts by start, end and original index without changing input records', () => {
  const rows = [
    shift('2028-03-12T03:30', '2028-03-12T04:30'),
    shift('2028-03-12T01:30', '2028-03-12T03:30'),
    shift('2028-03-12T01:30', '2028-03-12T02:30'),
    shift('2028-03-12T01:30', '2028-03-12T02:30'),
    shift('2028-03-11T23:00', '2028-03-12T01:30'),
  ];
  const { days } = getWeekSchedule(rows, '2028-03-06');
  const expectedOrder = [4, 2, 3, 1, 0];
  assert.deepEqual(days[6].shifts.map(entry => entry.index), expectedOrder);
  assert.equal(days[6].shifts[0].record, rows[4]);
  assert.equal(days[6].shifts.at(-1).record, rows[0]);
});

test('shows all undated shifts separately and applies the Unassigned filter to both groups', () => {
  const rows = [
    [site, officer, { legacyText: 'Night' }],
    shift('2028-04-03T08:00', '2028-04-03T16:00', null),
    [site, null, { legacyText: '' }],
    shift('2028-04-03T09:00', '2028-04-03T17:00'),
  ];

  const all = getWeekSchedule(rows, '2028-04-03');
  assert.deepEqual(all.days[0].shifts.map(entry => entry.index), [1, 3]);
  assert.deepEqual(all.undated, [{ record: rows[0], index: 0 }, { record: rows[2], index: 2 }]);

  const unassigned = getWeekSchedule(rows, '2028-04-03', true);
  assert.deepEqual(unassigned.days[0].shifts, [{ record: rows[1], index: 1 }]);
  assert.deepEqual(unassigned.undated, [{ record: rows[2], index: 2 }]);
});

test('groups visible staffing slots by group ID without merging identical independent shifts', () => {
  const period = { start: '2028-04-03T08:00', end: '2028-04-03T16:00' };
  const rows = [
    [site, officer, { ...period, staffingGroup: 'staffing-1' }],
    [site, null, period],
    [site, null, { ...period, staffingGroup: 'staffing-2' }],
    [site, null, { ...period, staffingGroup: 'staffing-1' }],
    [site, null, period],
    [site, null, { ...period, staffingGroup: 'staffing-1' }],
  ];
  const entries = getWeekSchedule(rows, '2028-04-03').days[0].shifts;
  const original = structuredClone(entries);

  const all = groupScheduleEntries(entries);
  assert.deepEqual(all, [
    { record: rows[0], index: 0, officers: [officer, null, null] },
    { record: rows[1], index: 1, officers: [null] },
    { record: rows[2], index: 2, officers: [null] },
    { record: rows[4], index: 4, officers: [null] },
  ]);
  assert.equal(all[0].record, rows[0]);
  assert.deepEqual(entries, original);

  const unassigned = getWeekSchedule(rows, '2028-04-03', true).days[0].shifts;
  assert.deepEqual(groupScheduleEntries(unassigned), [
    { record: rows[1], index: 1, officers: [null] },
    { record: rows[2], index: 2, officers: [null] },
    { record: rows[3], index: 3, officers: [null, null] },
    { record: rows[4], index: 4, officers: [null] },
  ]);
});

test('builds sorted site lanes for visible shifts and empty active destinations', () => {
  const period = { start: '2028-04-03T22:00', end: '2028-04-04T06:00', staffingGroup: 'staffing-1' };
  const rows = [
    [{ id: 'site-3', label: 'Former North entrance name' }, officer, period],
    [{ id: 'site-3', label: 'Former North entrance name' }, null, period],
    [{ id: 'site-4', label: 'Former Warehouse name' }, officer, { start: '2028-04-03T06:00', end: '2028-04-03T08:00' }],
    [{ id: 'site-6', label: 'Old dock' }, null, { start: '2028-04-04T06:00', end: '2028-04-04T08:00' }],
  ];
  const sites = [
    { id: 'site-1', values: ['Annex'] },
    { id: 'site-5', values: ['Empty archived site'], archived: true },
    { id: 'site-3', values: ['North entrance'] },
    { id: 'site-4', values: ['Warehouse'], archived: true },
    { id: 'site-2', values: ['Annex'] },
    { id: 'site-6', values: [''], unresolved: true },
  ];
  const { days } = getWeekSchedule(rows, '2028-04-03');
  const before = structuredClone(days);
  const lanes = getScheduleLanes(days, sites);

  assert.deepEqual(lanes.map(({ siteId, siteName, archived }) => [siteId, siteName, archived]), [
    ['site-1', 'Annex', false],
    ['site-2', 'Annex', false],
    ['site-3', 'North entrance', false],
    ['site-6', 'Old dock', true],
    ['site-4', 'Warehouse', true],
  ]);
  assert.deepEqual(lanes[0].days, days.map(({ date }) => ({ date, shifts: [] })));
  assert.deepEqual(lanes[2].days.slice(0, 2).map(day => day.shifts), [
    [{ record: rows[0], index: 0, officers: [officer, null] }],
    [{ record: rows[0], index: 0, officers: [officer, null] }],
  ]);
  assert.deepEqual(lanes[3].days[1].shifts, [{ record: rows[3], index: 3, officers: [null] }]);
  assert.deepEqual(lanes[4].days[0].shifts, [{ record: rows[2], index: 2, officers: [officer] }]);
  assert.deepEqual(days, before);

  const filtered = getScheduleLanes(getWeekSchedule(rows, '2028-04-03', true).days, sites);
  assert.deepEqual(filtered.map(lane => lane.siteId), ['site-1', 'site-2', 'site-3', 'site-6']);
  assert.deepEqual(filtered[2].days[0].shifts, [{ record: rows[1], index: 1, officers: [null] }]);
});

test('moves shift dates while retaining civil start times and overnight or multi-day durations', () => {
  assert.deepEqual(shiftRangeOnDate({ start: '2028-03-11T02:30', end: '2028-03-11T04:00' }, '2028-03-12'), {
    start: '2028-03-12T02:30', end: '2028-03-12T04:00',
  });
  assert.deepEqual(shiftRangeOnDate({ start: '2028-10-28T22:00', end: '2028-10-29T06:00' }, '2028-11-04'), {
    start: '2028-11-04T22:00', end: '2028-11-05T06:00',
  });
  assert.deepEqual(shiftRangeOnDate({ start: '2028-02-27T23:30', end: '2028-03-01T01:15' }, '2028-12-30'), {
    start: '2028-12-30T23:30', end: '2029-01-02T01:15',
  });
});

test('rejects undated shifts, invalid civil dates and moves outside the supported date range', () => {
  const overnight = { start: '2028-04-03T22:00', end: '2028-04-04T06:00' };
  assert.throws(() => shiftRangeOnDate({ legacyText: 'Night' }, '2028-04-10'), /add start and end dates/i);
  assert.throws(() => shiftRangeOnDate({ ...overnight, end: '2028-04-03T06:00' }, '2028-04-10'), /valid start and end/i);
  for (const date of ['2027-02-29', '2028-2-29', '0000-01-01', '+010000-01-01']) {
    assert.throws(() => shiftRangeOnDate(overnight, date), /choose a valid date/i);
  }
  assert.throws(() => shiftRangeOnDate(overnight, '9999-12-31'), /outside the supported date range/i);
  assert.deepEqual(shiftRangeOnDate(overnight, '0001-01-01'), {
    start: '0001-01-01T22:00', end: '0001-01-02T06:00',
  });
});

test('groups coverage by stable site IDs and sorts each day by current name and ID', () => {
  const rows = [
    [{ id: 'site-4', label: 'Former warehouse name' }, officer, { start: '2028-04-03T06:00', end: '2028-04-03T08:00' }],
    [{ id: 'site-2', label: 'Different recorded name' }, null, { start: '2028-04-03T07:00', end: '2028-04-03T09:00' }],
    [{ id: 'site-4', label: 'Another warehouse name' }, null, { start: '2028-04-03T09:00', end: '2028-04-03T11:00' }],
    [{ id: 'site-5', label: 'Annex' }, officer, { start: '2028-04-03T10:00', end: '2028-04-03T12:00' }],
  ];
  const sites = [
    { id: 'site-4', values: ['Warehouse'] },
    { id: 'site-2', values: ['Warehouse'] },
  ];
  const { days } = getWeekSchedule(rows, '2028-04-03');

  const officers = [{ id: officer.id, values: [officer.label] }];

  assert.deepEqual(getStaffingCoverage(days, sites, officers), [
    {
      date: '2028-04-03', siteId: 'site-5', siteName: 'Annex',
      assigned: 1, unassigned: 0, unresolved: 0, scheduledOfficers: 1, target: null, shortfall: null,
    },
    {
      date: '2028-04-03', siteId: 'site-2', siteName: 'Warehouse',
      assigned: 0, unassigned: 1, unresolved: 0, scheduledOfficers: 0, target: null, shortfall: null,
    },
    {
      date: '2028-04-03', siteId: 'site-4', siteName: 'Warehouse',
      assigned: 1, unassigned: 1, unresolved: 0, scheduledOfficers: 1, target: null, shortfall: null,
    },
  ]);
});

test('counts overnight shifts by day and distinguishes archived assignments from unresolved ones', () => {
  const unresolved = { id: 'officer-7', label: 'Avery' };
  const rows = [
    shift('2028-04-03T22:00', '2028-04-04T06:00'),
    shift('2028-04-03T22:00', '2028-04-04T00:00', null),
    shift('2028-04-03T22:00', '2028-04-04T06:00', unresolved),
    [site, null, { legacyText: 'Night' }],
  ];
  const { days } = getWeekSchedule(rows, '2028-04-03');
  const sites = [{ id: site.id, values: [site.label] }];
  const officers = [
    { id: officer.id, values: [officer.label], archived: true, unresolved: false },
    { id: unresolved.id, values: [unresolved.label], archived: true, unresolved: true },
  ];

  assert.deepEqual(getStaffingCoverage(days, sites, officers), [
    {
      date: '2028-04-03', siteId: site.id, siteName: site.label,
      assigned: 1, unassigned: 1, unresolved: 1, scheduledOfficers: 1, target: null, shortfall: null,
    },
    {
      date: '2028-04-04', siteId: site.id, siteName: site.label,
      assigned: 1, unassigned: 0, unresolved: 1, scheduledOfficers: 1, target: null, shortfall: null,
    },
  ]);
  assert.deepEqual(getStaffingCoverage(getWeekSchedule(rows.slice(-1), '2028-04-03').days, sites, officers), []);
});

test('compares the target with distinct scheduled officer IDs for each site and day', () => {
  const otherOfficer = { id: 'officer-8', label: officer.label };
  const unresolved = { id: 'officer-7', label: 'Legacy officer' };
  const rows = [
    shift('2028-04-03T08:00', '2028-04-03T10:00'),
    shift('2028-04-03T22:00', '2028-04-04T06:00', { ...officer, label: 'Old name' }),
    shift('2028-04-03T08:00', '2028-04-03T14:00', unresolved),
    shift('2028-04-03T19:00', '2028-04-03T23:00', null),
    shift('2028-04-04T05:00', '2028-04-04T10:00', otherOfficer),
  ];
  const sites = [{ id: site.id, values: ['Renamed warehouse'], dailyStaffingTarget: 2 }];
  const officers = [
    { id: officer.id, values: [officer.label], archived: true },
    { id: otherOfficer.id, values: [otherOfficer.label] },
    { id: unresolved.id, values: [unresolved.label], archived: true, unresolved: true },
  ];
  const { days } = getWeekSchedule(rows, '2028-04-03');

  const coverage = getStaffingCoverage(days, sites, officers);
  assert.deepEqual(coverage[0], {
    date: '2028-04-03', siteId: site.id, siteName: 'Renamed warehouse',
    assigned: 2, unassigned: 1, unresolved: 1, scheduledOfficers: 1, target: 2, shortfall: 1,
  });
  assert.deepEqual(coverage[1], {
    date: '2028-04-04', siteId: site.id, siteName: 'Renamed warehouse',
    assigned: 2, unassigned: 0, unresolved: 0, scheduledOfficers: 2, target: 2, shortfall: 0,
  });
  assert.deepEqual(coverage.slice(2).map(({ date, scheduledOfficers, target, shortfall }) => (
    [date, scheduledOfficers, target, shortfall]
  )), [
    ['2028-04-05', 0, 2, 2],
    ['2028-04-06', 0, 2, 2],
    ['2028-04-07', 0, 2, 2],
    ['2028-04-08', 0, 2, 2],
    ['2028-04-09', 0, 2, 2],
  ]);
});

test('keeps zero targets active and omits targets for unset, archived and unresolved sites', () => {
  const referencedSites = [
    site,
    { id: 'site-5', label: 'Archived' },
    { id: 'site-6', label: 'Unresolved' },
    { id: 'site-7', label: 'Unset' },
  ];
  const rows = referencedSites.map(site => [
    site,
    officer,
    { start: '2028-04-03T07:00', end: '2028-04-03T09:00' },
  ]);
  const sites = [
    { id: site.id, values: [site.label], dailyStaffingTarget: 0 },
    { id: 'site-5', values: ['Archived'], archived: true, dailyStaffingTarget: 2 },
    { id: 'site-6', values: ['Unresolved'], archived: true, unresolved: true, dailyStaffingTarget: 2 },
    { id: 'site-7', values: ['Unset'] },
  ];
  const { days } = getWeekSchedule(rows, '2028-04-03');
  const coverage = getStaffingCoverage(days, sites, [{ id: officer.id, values: [officer.label] }]);

  assert.deepEqual(coverage.slice(0, 4).map(({ siteId, scheduledOfficers, target, shortfall }) => (
    [siteId, scheduledOfficers, target, shortfall]
  )), [
    ['site-5', 1, null, null],
    ['site-6', 1, null, null],
    ['site-7', 1, null, null],
    [site.id, 1, 0, 0],
  ]);
  assert.equal(coverage.length, 10);
  assert.deepEqual(coverage.at(-1), {
    date: '2028-04-09', siteId: site.id, siteName: site.label,
    assigned: 0, unassigned: 0, unresolved: 0, scheduledOfficers: 0, target: 0, shortfall: 0,
  });
});

test('adds empty coverage rows only on dates in the selected week that support shifts', () => {
  const sites = [{ id: site.id, values: [site.label], dailyStaffingTarget: 2 }];
  const officers = [{ id: officer.id, values: [officer.label] }];
  const rows = [shift('9999-12-26T23:00', '9999-12-27T06:00')];

  const { days } = getWeekSchedule(rows, '9999-12-27');
  const coverage = getStaffingCoverage(days, sites, officers);
  assert.deepEqual(coverage.map(({ date, scheduledOfficers, shortfall }) => (
    [date, scheduledOfficers, shortfall]
  )), [
    ['9999-12-27', 1, 1],
    ['9999-12-28', 0, 2],
    ['9999-12-29', 0, 2],
    ['9999-12-30', 0, 2],
    ['9999-12-31', 0, 2],
  ]);
});
