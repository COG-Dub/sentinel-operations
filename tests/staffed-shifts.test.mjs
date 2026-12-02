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

test('expands a single shift and collapses it again without losing its original metadata', () => {
  const store = openRecords();
  const original = structuredClone(store.db.Scheduling[0]);
  const unrelated = structuredClone(store.db.Scheduling[1]);
  const [site, officer] = original;
  const tail = { imported: true };
  commitRecords(store, db => {
    db.Scheduling[0].push(tail);
    const [added, retained] = saveStaffedShift(db, 0, site, [null, officer], start, end, [null, 0]);
    const staffingGroup = added[2].staffingGroup;
    assert.equal(typeof staffingGroup, 'string');
    assert.deepEqual(added, [site, null, { start, end, staffingGroup }]);
    assert.deepEqual(retained, [site, officer, { ...original[2], start, end, staffingGroup }, tail]);
  });
  const reopened = openRecords();
  assert.equal(getShiftAssignments(reopened.db.Scheduling, 1).length, 2);
  assert.deepEqual(reopened.db.Scheduling[2], unrelated);
  commitRecords(reopened, db => {
    saveStaffedShift(db, 1, site, [officer], start, end, [1]);
  });
  assert.deepEqual(openRecords().db.Scheduling, [
    [site, officer, { ...original[2], start, end }, tail],
    unrelated,
  ]);
});

test('preserves group identity and mapped slot details when resizing and reordering', () => {
  const store = openRecords();
  const site = reference(store.db.Sites[0]);
  const [first, second] = store.db.Officers.map(reference);
  let staffingGroup;
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '3');
    const rows = saveStaffedShift(db, null, site, [first, null, second], start, end);
    staffingGroup = rows[0][2].staffingGroup;
    rows[0][2].legacyText = 'First slot';
    rows[2].push({ license: 'Second slot' });
    db.Officers[0].archived = true;
  });

  assert.throws(() => commitRecords(store, db => {
    saveStaffedShift(db, 2, site, [first, second], start, end, [2, 0]);
  }), /saved officer or Unassigned/i);
  commitRecords(store, db => saveStaffedShift(db, 3, site, [second, first], start, end, [2, 0]));
  assert.deepEqual(openRecords().db.Scheduling.slice(2), [
    [site, second, { start, end, staffingGroup }, { license: 'Second slot' }],
    [site, first, { start, end, staffingGroup, legacyText: 'First slot' }],
  ]);

  commitRecords(store, db => saveStaffedShift(db, 3, site, [first, null, second], start, end, [1, null, 0]));
  assert.deepEqual(openRecords().db.Scheduling.slice(2), [
    [site, first, { start, end, staffingGroup, legacyText: 'First slot' }],
    [site, null, { start, end, staffingGroup }],
    [site, second, { start, end, staffingGroup }, { license: 'Second slot' }],
  ]);
});

test('rejects invalid resizes and blocks removal until an occupied slot was saved as unassigned', () => {
  const store = openRecords();
  const site = reference(store.db.Sites[0]);
  const [first, second] = store.db.Officers.map(reference);
  commitRecords(store, db => {
    setSiteStaffingTarget(db.Sites[0], '2');
    saveStaffedShift(db, null, site, [first, second], start, end);
  });
  const before = saved;

  for (const [officers, origins, message] of [
    [[first], [0], /Unassigned and save/i],
    [[first, second], [0, 0], /different saved slot/i],
    [[first, second], [0, 2], /different saved slot/i],
    [[first, second], [0, '1'], /different saved slot/i],
    [[first, second], [0], /valid source/i],
    [[], [], /between 1 and 100/i],
    [Array(101).fill(null), Array(101).fill(null), /between 1 and 100/i],
  ]) {
    assert.throws(() => saveStaffedShift(store.db, 2, site, officers, start, end, origins), message);
    assert.deepEqual(store.db, JSON.parse(before));
    assert.equal(saved, before);
  }
  assert.throws(() => saveStaffedShift(store.db, null, site, [null], start, end, [null]), /requires 2 officer slots/i);
  assert.throws(() => saveStaffedShift(store.db, 2, site, [first], start, end), /requires 2 officer slots/i);

  commitRecords(store, db => saveStaffedShift(db, 2, site, [first, null], start, end, [0, 1]));
  commitRecords(store, db => saveStaffedShift(db, 2, site, [first], start, end, [0]));
  assert.deepEqual(openRecords().db.Scheduling.slice(2), [[site, first, { start, end }]]);
});

test('rolls back a resize when a new officer has an overlapping shift outside the edited group', () => {
  const store = openRecords();
  const [site, anotherSite] = store.db.Sites.map(reference);
  const [first, second] = store.db.Officers.map(reference);
  commitRecords(store, db => {
    saveStaffedShift(db, null, site, [first], start, end);
    saveStaffedShift(db, null, anotherSite, [second], start, end);
  });
  const before = saved;
  assert.throws(() => commitRecords(store, db => {
    saveStaffedShift(db, 2, site, [first, second], start, end, [0, null]);
  }), /overlapping shift/i);
  assert.deepEqual(store.db, JSON.parse(before));
  assert.equal(saved, before);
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
