import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addDirectoryRecord, commitRecords, openRecords, saveShift } from '../records.js';

let saved;

beforeEach(() => {
  saved = null;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => saved,
      setItem: (key, value) => { saved = value; },
    },
  });
});

function reference(record) {
  return { id: record.id, label: record.values[0] };
}

function writeShift(store, values, start, end, index = null) {
  commitRecords(store, db => saveShift(db, index, values, start, end));
}

test('migrates version 1 without guessing dates and preserves the original text when dated', () => {
  const site = { id: 'site-5', label: 'Former site name' };
  const officer = { id: 'officer-7', label: 'Former officer name' };
  const metadata = { imported: true };
  const versionOne = {
    schemaVersion: 1,
    Sites: [{ id: site.id, values: ['Renamed site'], archived: false, unresolved: false }],
    Officers: [{ id: officer.id, values: ['Avery', 'Armed', 'Active'], archived: true, unresolved: false }],
    Scheduling: [[site, officer, '22:00–06:00, check the north gate', metadata]],
    Timekeeping: [[officer, '8', 'Pending']],
    Reports: [],
    Performance: [],
    Compliance: [],
    Patrols: [],
    Contracts: [],
  };
  saved = JSON.stringify(versionOne);
  const store = openRecords();
  const legacyText = versionOne.Scheduling[0][2];
  assert.equal(store.readOnly, false);
  assert.equal(store.db.schemaVersion, 4);
  assert.deepEqual(store.db.Officers[0].values, ['Avery', ['Armed'], 'Active']);
  assert.deepEqual(store.db.Scheduling[0], [site, officer, { legacyText }, metadata]);
  assert.deepEqual(store.db.Timekeeping, versionOne.Timekeeping);
  assert.deepEqual(JSON.parse(saved), versionOne);

  const start = '2027-03-06T22:00';
  const end = '2027-03-07T06:00';
  writeShift(store, [site, officer], start, end, 0);
  assert.deepEqual(openRecords().db.Scheduling[0], [site, officer, { start, end, legacyText }, metadata]);

  const revisedEnd = '2027-03-07T06:30';
  writeShift(store, [site, officer], start, revisedEnd, 0);
  assert.deepEqual(openRecords().db.Scheduling[0], [
    site, officer, { start, end: revisedEnd, legacyText }, metadata,
  ]);
});

test('rejects invalid calendar values and nonpositive durations without writing', () => {
  const store = openRecords();
  const assignments = [reference(store.db.Sites[0]), reference(store.db.Officers[0])];
  for (const [start, end, message] of [
    ['', '2028-03-01T01:00', /valid shift start/i],
    ['2028-02-29T23:00', '', /valid shift end/i],
    ['2027-02-29T23:00', '2027-03-01T01:00', /valid shift start/i],
    ['2028-02-29T24:00', '2028-03-01T01:00', /valid shift start/i],
    ['2028-02-29T23:00Z', '2028-03-01T01:00', /valid shift start/i],
    ['2028-02-29T23:00', '2028-02-29T01:00', /end must be after/i],
    ['2028-02-29T23:00', '2028-02-29T23:00', /end must be after/i],
  ]) {
    assert.throws(() => writeShift(store, assignments, start, end), message);
  }
  assert.equal(saved, null);
  assert.equal(store.db.Scheduling.length, 2);
  writeShift(store, assignments, '2028-02-29T23:00', '2028-03-01T01:00');
  assert.deepEqual(openRecords().db.Scheduling.at(-1)[2], {
    start: '2028-02-29T23:00',
    end: '2028-03-01T01:00',
  });
});

test('rejects cross-site overlaps for the same officer ID and allows adjacent shifts and edits', () => {
  const store = openRecords();
  const [firstSite, secondSite] = store.db.Sites.map(reference);
  const officer = reference(store.db.Officers[0]);
  commitRecords(store, db => addDirectoryRecord(db, 'Officers', [officer.label, ['Unarmed'], 'Active']));
  const duplicateName = reference(store.db.Officers.at(-1));
  const start = '2027-06-01T22:00';
  const end = '2027-06-02T06:00';
  const nextEnd = '2027-06-02T10:00';

  writeShift(store, [firstSite, officer], start, end);
  const rowIndex = store.db.Scheduling.length - 1;
  const beforeConflict = saved;
  assert.throws(
    () => writeShift(store, [secondSite, { ...officer, label: 'Changed name' }], '2027-06-02T05:00', nextEnd),
    /overlap|already assigned|conflict/i,
  );
  assert.equal(saved, beforeConflict);
  writeShift(store, [secondSite, officer], end, nextEnd);
  writeShift(store, [secondSite, officer], start, end, rowIndex);
  assert.throws(
    () => writeShift(store, [secondSite, officer], start, nextEnd, rowIndex),
    /overlap|already assigned|conflict/i,
  );

  writeShift(store, [secondSite, duplicateName], start, end);
  writeShift(store, [secondSite, null], start, end);
  writeShift(store, [firstSite, null], start, end);
  assert.equal(openRecords().db.Scheduling.length, 7);
});
