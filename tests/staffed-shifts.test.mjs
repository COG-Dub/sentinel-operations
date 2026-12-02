import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  commitRecords, deleteStaffedShift, getShiftAssignments, maxStaffingSlots, openRecords, saveStaffedShift,
  setOfficerJobTitle, setSiteStaffingTarget,
} from '../records.js';

const start = '2027-06-15T22:00';
const end = '2027-06-16T06:00';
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

test('adds the required slots in order and reloads assigned and unassigned group members', () => {
  const store = openRecords();
  const site = reference(store.db.Sites[0]);
  const officers = store.db.Officers.map(reference);
  let records;
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '3');
    records = saveStaffedShift(db, null, site, [officers[0], null, officers[1]], start, end);
  });

  assert.equal(records.length, 3);
  const group = records[0][2].staffingGroup;
  assert.equal(typeof group, 'string');
  assert.deepEqual(records, [officers[0], null, officers[1]].map(officer => (
    [site, officer, { start, end, staffingGroup: group }]
  )));
  const reopened = openRecords();
  assert.equal(reopened.readOnly, false);
  assert.deepEqual(getShiftAssignments(reopened.db.Scheduling, 3), records.map((record, position) => ({
    record, index: position + 2,
  })));
  assert.deepEqual(getShiftAssignments(reopened.db.Scheduling, null), []);
  assert.deepEqual(getShiftAssignments(reopened.db.Scheduling, 0), [{ record: reopened.db.Scheduling[0], index: 0 }]);
});

test('edits a whole group, retains its size and metadata, and deletes through any member', () => {
  const store = openRecords();
  const [firstSite, secondSite] = store.db.Sites.map(reference);
  const [firstOfficer, secondOfficer] = store.db.Officers.map(reference);
  const legacy = structuredClone(store.db.Scheduling);
  const tail = { imported: true };
  let group;
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '3');
    const records = saveStaffedShift(db, null, firstSite, [firstOfficer, secondOfficer, null], start, end);
    group = records[0][2].staffingGroup;
    records[1][2].legacyText = 'Supervisor note';
    records[1].push(tail);
    db.Scheduling.splice(2, 0, ...db.Scheduling.splice(1, 1));
  });
  const revisedStart = '2027-06-15T23:00';
  const revisedEnd = '2027-06-16T07:00';
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[1], '1');
    saveStaffedShift(db, 3, secondSite, [secondOfficer, null, firstOfficer], revisedStart, revisedEnd);
  });
  const reopened = openRecords();
  const shift = { start: revisedStart, end: revisedEnd, staffingGroup: group };
  assert.deepEqual(getShiftAssignments(reopened.db.Scheduling, 3), [
    { record: [secondSite, secondOfficer, shift], index: 1 },
    { record: [secondSite, null, { ...shift, legacyText: 'Supervisor note' }, tail], index: 3 },
    { record: [secondSite, firstOfficer, shift], index: 4 },
  ]);
  commitRecords(reopened, db => deleteStaffedShift(db, 3));
  assert.deepEqual(openRecords().db.Scheduling, legacy);
});

test('rejects wrong slot counts, duplicates, invalid references and conflicts without saving partial groups', () => {
  const store = openRecords();
  const [firstSite, secondSite] = store.db.Sites.map(reference);
  const [firstOfficer, secondOfficer] = store.db.Officers.map(reference);
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '2');
    saveStaffedShift(db, null, secondSite, [secondOfficer], start, end);
  });

  const before = saved;
  for (const [officers, message] of [
    [[firstOfficer], /requires 2 officer slots/i],
    [[firstOfficer, firstOfficer], /only one slot/i],
    [[firstOfficer, { id: 'officer-999', label: 'Missing' }], /saved officer/i],
    [[firstOfficer, secondOfficer], /overlapping shift/i],
  ]) {
    assert.throws(() => saveStaffedShift(store.db, null, firstSite, officers, start, end), message);
    assert.deepEqual(store.db, JSON.parse(before));
    assert.equal(saved, before);
  }

  commitRecords(store, db => saveStaffedShift(db, null, firstSite, [firstOfficer, null], start, end));
  const beforeEdit = saved;
  assert.throws(() => commitRecords(store, db => {
    saveStaffedShift(db, 4, firstSite, [null, secondOfficer], start, end);
  }), /overlapping shift/i);
  assert.equal(saved, beforeEdit);
  assert.deepEqual(store.db, JSON.parse(beforeEdit));
});

test('keeps single-slot shifts ungrouped and supports the maximum number of open slots', () => {
  const store = openRecords();
  const [firstSite, secondSite] = store.db.Sites.map(reference);
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '0');
    setSiteStaffingTarget(db.Sites[1], String(maxStaffingSlots));
    saveStaffedShift(db, null, firstSite, [null], start, end);
    saveStaffedShift(db, null, secondSite, Array(maxStaffingSlots).fill(null), start, end);
  });
  const rows = openRecords().db.Scheduling;
  assert.deepEqual(rows[2], [firstSite, null, { start, end }]);
  assert.equal(getShiftAssignments(rows, 3).length, maxStaffingSlots);
});

test('rejects inconsistent or duplicate groups at the storage boundary', () => {
  const store = openRecords();
  const [site, anotherSite] = store.db.Sites.map(reference);
  const [officer] = store.db.Officers.map(reference);
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '2');
    saveStaffedShift(db, null, site, [officer, null], start, end);
  });
  const before = saved;
  for (const invalidate of [
    db => { db.Scheduling.pop(); },
    db => { db.Scheduling[3][0] = anotherSite; },
    db => { db.Scheduling[3][1] = officer; },
    db => { db.Scheduling[3][2].end = '2027-06-16T07:00'; },
    db => { db.Scheduling[3][2].staffingGroup = ''; },
  ]) {
    assert.throws(() => commitRecords(store, invalidate), /staffing group/i);
    assert.equal(saved, before);
  }

  const corrupted = JSON.parse(before);
  corrupted.Scheduling[3][2].staffingGroup = '';
  saved = JSON.stringify(corrupted);
  assert.equal(openRecords().readOnly, true);
  assert.deepEqual(JSON.parse(saved), corrupted);
});

test('trims and persists optional officer job titles, validates their limits and clears blank titles', () => {
  const store = openRecords();
  assert.equal(Object.hasOwn(store.db.Officers[0], 'jobTitle'), false);
  commitRecords(store, db => setOfficerJobTitle(db.Officers[0], '  Patrol Officer  '));
  assert.equal(openRecords().db.Officers[0].jobTitle, 'Patrol Officer');

  const before = saved;
  assert.throws(() => commitRecords(store, db => setOfficerJobTitle(db.Officers[0], 'a'.repeat(121))), /job title/i);
  assert.throws(() => commitRecords(store, db => { db.Officers[0].jobTitle = null; }), /officer entry/i);
  assert.equal(saved, before);
  commitRecords(store, db => setOfficerJobTitle(db.Officers[0], '   '));
  assert.equal(Object.hasOwn(openRecords().db.Officers[0], 'jobTitle'), false);
});
