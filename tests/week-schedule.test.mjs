import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCalendarDays, getStaffingCoverage, getWeekSchedule, getWeekStart } from '../week-schedule.js';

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
    { date: '2028-04-03', siteId: 'site-5', siteName: 'Annex', assigned: 1, unassigned: 0, unresolved: 0 },
    { date: '2028-04-03', siteId: 'site-2', siteName: 'Warehouse', assigned: 0, unassigned: 1, unresolved: 0 },
    { date: '2028-04-03', siteId: 'site-4', siteName: 'Warehouse', assigned: 1, unassigned: 1, unresolved: 0 },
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
    { date: '2028-04-03', siteId: site.id, siteName: site.label, assigned: 1, unassigned: 1, unresolved: 1 },
    { date: '2028-04-04', siteId: site.id, siteName: site.label, assigned: 1, unassigned: 0, unresolved: 1 },
  ]);
  assert.deepEqual(getStaffingCoverage(getWeekSchedule(rows.slice(-1), '2028-04-03').days, sites, officers), []);
});
