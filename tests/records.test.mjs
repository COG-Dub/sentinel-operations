import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { addDirectoryRecord, commitRecords, openRecords, readReference, unassigned } from '../records.js';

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

test('migrates the old prototype and preserves names, other data and unassigned shifts', () => {
  const legacy = {
    Officers: [['Avery', 'Armed', 'Active']],
    Scheduling: [['Warehouse', 'Avery', 'Night'], ['Lobby', 'Unassigned', 'Day']],
    Reports: [['Warehouse', 'Original notes', 'Draft']],
    Patrols: [['Gate', 'East entrance', 'Completed']],
    extra: { enabled: true },
  };
  saved = JSON.stringify(legacy);
  const store = openRecords();
  assert.equal(store.readOnly, false);
  assert.deepEqual(store.db.Sites.map(site => site.values[0]), ['Warehouse', 'Lobby', 'Gate']);
  assert.deepEqual(store.db.Scheduling[0], [
    { id: store.db.Sites[0].id, label: 'Warehouse' },
    { id: store.db.Officers[0].id, label: 'Avery' },
    { legacyText: 'Night' },
  ]);
  assert.equal(store.db.Scheduling[1][1], null);
  assert.deepEqual(JSON.parse(saved), legacy);
  commitRecords(store, db => addDirectoryRecord(db, 'Sites', ['Annex']));
  assert.deepEqual(openRecords().db, store.db);
  assert.deepEqual(store.db.extra, legacy.extra);
});

test('keeps removed sites and ambiguous, missing or archived officers historical', () => {
  saved = JSON.stringify({
    Sites: [],
    Officers: [['Pat', 'Armed', 'Active'], ['Pat', 'Unarmed', 'Active'], ['Taylor', 'Armed', 'Archived']],
    Scheduling: [['Old dock', 'Pat', 'Day'], ['Old dock', 'Taylor', 'Night']],
    Performance: [['Former employee', 'Evidence', 'Draft']],
  });
  const { db } = openRecords();
  assert.equal(db.Sites.length, 1);
  assert.equal(db.Sites[0].archived, true);
  assert.equal(db.Scheduling[0][0].label, 'Old dock');
  assert.equal(db.Officers.filter(record => record.unresolved).length, 2);
  const previous = db.Scheduling[0][1];
  assert.equal(previous.label, 'Pat');
  assert.equal(db.Officers.find(record => record.id === previous.id).unresolved, true);
  assert.equal(db.Officers.find(record => record.id === db.Scheduling[1][1].id).archived, true);
  assert.equal(readReference(db, 'Officers', 'Officer', 'Scheduling', previous.id, previous), previous);
  assert.throws(() => readReference(db, 'Officers', 'Officer', 'Scheduling', previous.id), /Choose a saved officer/);
  assert.equal(readReference(db, 'Officers', 'Officer', 'Scheduling', unassigned), null);
  assert.throws(() => readReference(db, 'Officers', 'Officer', 'Timekeeping', unassigned), /Choose a saved officer/);
});

test('validates IDs, keeps linked records after archiving and rejects stale writes', () => {
  const store = openRecords();
  const stale = openRecords();
  const siteId = store.db.Sites[0].id;
  const original = store.db.Scheduling[0][0];
  commitRecords(store, db => {
    db.Sites[0].values[0] = 'Renamed';
    db.Sites[0].archived = true;
  });
  assert.equal(store.db.Sites[0].id, siteId);
  assert.deepEqual(store.db.Scheduling[0][0], original);
  assert.throws(() => commitRecords(store, db => { db.Sites.push(db.Sites[0]); }), /invalid record reference/);
  assert.throws(() => commitRecords(store, db => {
    db.Reports[0][0] = { id: db.Officers[0].id, label: 'Wrong directory' };
  }), /invalid record reference/);
  assert.throws(() => commitRecords(stale, db => addDirectoryRecord(db, 'Sites', ['Stale'])), /another tab/);
  assert.deepEqual(openRecords().db, store.db);
});

test('keeps unreadable data and failed writes intact', () => {
  saved = '{"schemaVersion":999}';
  const unsupported = openRecords();
  assert.equal(unsupported.readOnly, true);
  assert.throws(() => commitRecords(unsupported, () => {}), /read-only/);
  assert.equal(saved, '{"schemaVersion":999}');
  for (const invalid of ['true', '[]', 'null', 'corrupted']) {
    saved = invalid;
    assert.equal(openRecords().readOnly, true);
    assert.equal(saved, invalid);
  }

  saved = null;
  const store = openRecords();
  localStorage.setItem = () => { throw new Error('Simulated quota exceeded'); };
  const original = store.db;
  assert.throws(() => commitRecords(store, db => addDirectoryRecord(db, 'Sites', ['Annex'])), /could not save/);
  assert.equal(store.db, original);
  assert.equal(saved, null);
});
