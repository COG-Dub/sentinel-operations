import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  addDirectoryRecord, commitRecords, officerQualifications, officerStatuses, openRecords,
  readOfficerQualifications, readOfficerStatus, readReference,
} from '../records.js';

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

test('migrates unversioned officer details and recognizes only combinations of known qualifications', () => {
  const legacy = {
    Officers: [
      ['Avery', 'Armed, AED/First Aid; CPR, CPR', 'Active'],
      ['Morgan', 'Armed; Custom Training', 'Legacy status'],
      ['Jordan', 'Unarmed', 'Archived'],
    ],
    Scheduling: [['North Site', 'Former Officer', 'Evening']],
  };
  saved = JSON.stringify(legacy);

  const { db, readOnly } = openRecords();
  assert.equal(readOnly, false);
  assert.equal(db.schemaVersion, 3);
  assert.deepEqual(db.Officers.map(officer => officer.values), [
    ['Avery', ['Armed', 'AED/First Aid', 'CPR'], 'Active'],
    ['Morgan', ['Armed; Custom Training'], 'Legacy status'],
    ['Jordan', ['Unarmed'], 'Archived'],
    ['Former Officer', [], ''],
  ]);
  assert.equal(db.Officers[2].archived, true);
  assert.equal(db.Officers[3].archived, true);
  assert.equal(db.Officers[3].unresolved, true);
  assert.equal(db.Scheduling[0][1].id, db.Officers[3].id);
  assert.deepEqual(JSON.parse(saved), legacy);
});

test('migrates version 2 without changing officer identities, archives or saved shift details', () => {
  const site = { id: 'site-1', label: 'Historical site' };
  const officer = { id: 'officer-8', label: 'Historical officer' };
  const shift = { start: '2027-11-01T22:00', end: '2027-11-02T06:00', legacyText: 'Night shift' };
  const db = {
    schemaVersion: 2,
    Sites: [{ id: site.id, values: ['Renamed site'], archived: false, unresolved: false }],
    Officers: [{
      id: officer.id,
      values: ['Renamed officer', '  Special Training  ', 'Legacy status', { custom: true }],
      archived: true,
      unresolved: false,
      audit: { imported: true },
    }],
    Scheduling: [[site, officer, shift]],
    Timekeeping: [[officer, '8', 'Pending']],
    Reports: [],
    Compliance: [],
    Patrols: [],
    Contracts: [],
    Performance: [],
    metadata: { imported: true },
  };
  saved = JSON.stringify(db);

  const store = openRecords();
  assert.equal(store.readOnly, false);
  assert.deepEqual(store.db.Officers[0], {
    ...db.Officers[0],
    values: ['Renamed officer', ['  Special Training  '], 'Legacy status', { custom: true }],
  });
  assert.deepEqual(store.db.Scheduling, db.Scheduling);
  assert.deepEqual(store.db.Timekeeping, db.Timekeeping);
  assert.deepEqual(store.db.metadata, db.metadata);
  assert.deepEqual(JSON.parse(saved), db);

  commitRecords(store, updated => addDirectoryRecord(updated, 'Sites', ['Annex']));
  assert.equal(JSON.parse(saved).schemaVersion, 3);
  assert.deepEqual(openRecords().db, store.db);
});

test('validates selected catalogs, de-duplicates qualifications, and limits legacy options to their original officer', () => {
  assert.deepEqual(readOfficerQualifications(officerQualifications), officerQualifications);
  assert.deepEqual(officerStatuses.map(status => readOfficerStatus(status)), officerStatuses);
  assert.deepEqual(
    readOfficerQualifications(['Historical Training', 'CPR', 'CPR'], ['Historical Training']),
    ['Historical Training', 'CPR'],
  );
  assert.equal(readOfficerStatus('Legacy status', 'Legacy status'), 'Legacy status');
  assert.throws(() => readOfficerQualifications([]), /at least one qualification/i);
  assert.throws(() => readOfficerQualifications(['Historical Training'], ['Other legacy value']), /from the list/i);
  assert.throws(() => readOfficerQualifications([' '], [' ']), /from the list/i);
  assert.throws(() => readOfficerQualifications(new Array(1)), /from the list/i);
  assert.throws(() => readOfficerStatus('', ''), /from the list/i);
  assert.throws(() => readOfficerStatus('Legacy status', 'Other legacy status'), /from the list/i);

  const store = openRecords();
  commitRecords(store, db => addDirectoryRecord(db, 'Officers', [
    'Morgan', readOfficerQualifications(['Unarmed']), readOfficerStatus('Inactive'),
  ]));
  const record = store.db.Officers.at(-1);
  assert.equal(record.archived, false);
  assert.deepEqual(readReference(store.db, 'Officers', 'Officer', 'Scheduling', record.id), {
    id: record.id, label: 'Morgan',
  });
});
