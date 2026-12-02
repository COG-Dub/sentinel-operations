import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  addDirectoryRecord, commitRecords, getRequiredOfficerSlots, maxStaffingSlots, openRecords, setSiteStaffingTarget,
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

test('opens existing version 3 and older records with no target without writing to storage', () => {
  const site = { id: 'site-1', values: ['Lobby'], archived: false, unresolved: false };
  const base = {
    Sites: [site], Officers: [], Scheduling: [], Timekeeping: [], Reports: [],
    Compliance: [], Patrols: [], Contracts: [], Performance: [],
  };
  for (const existing of [
    { ...base, schemaVersion: 3 },
    { ...base, schemaVersion: 2 },
    { ...base, schemaVersion: 1 },
    { Sites: [['Lobby']] },
  ]) {
    saved = JSON.stringify(existing);
    const store = openRecords();
    assert.equal(store.readOnly, false);
    assert.equal(store.db.schemaVersion, 4);
    assert.deepEqual(store.db.Sites[0], site);
    assert.equal(getRequiredOfficerSlots(store.db.Sites[0]), 1);
    assert.deepEqual(JSON.parse(saved), existing);
  }
});

test('persists site targets, including zero, and removes the property when cleared', () => {
  const store = openRecords();
  commitRecords(store, db => {
    const site = addDirectoryRecord(db, 'Sites', ['Annex']);
    setSiteStaffingTarget(site, '0003');
  });
  assert.equal(openRecords().db.Sites.at(-1).dailyStaffingTarget, 3);

  for (const value of ['0', String(maxStaffingSlots)]) {
    commitRecords(store, db => setSiteStaffingTarget(db.Sites.at(-1), value));
    const site = openRecords().db.Sites.at(-1);
    assert.equal(site.dailyStaffingTarget, Number(value));
    assert.equal(getRequiredOfficerSlots(site), Math.max(1, Number(value)));
  }

  commitRecords(store, db => setSiteStaffingTarget(db.Sites.at(-1), ''));
  assert.equal(Object.hasOwn(openRecords().db.Sites.at(-1), 'dailyStaffingTarget'), false);
  assert.equal(Object.hasOwn(JSON.parse(saved).Sites.at(-1), 'dailyStaffingTarget'), false);
});

test('keeps legacy targets above the new limit but caps generated slots', () => {
  const legacy = openRecords().db;
  legacy.schemaVersion = 3;
  legacy.Sites[0].dailyStaffingTarget = Number.MAX_SAFE_INTEGER;
  saved = JSON.stringify(legacy);
  const store = openRecords();
  assert.equal(store.readOnly, false);
  assert.equal(getRequiredOfficerSlots(store.db.Sites[0]), maxStaffingSlots);
  commitRecords(store, db => setSiteStaffingTarget(db.Sites[0], 'keep'));
  assert.equal(openRecords().db.Sites[0].dailyStaffingTarget, Number.MAX_SAFE_INTEGER);
  commitRecords(store, db => setSiteStaffingTarget(db.Sites[0], '3'));
  assert.equal(openRecords().db.Sites[0].dailyStaffingTarget, 3);
});

test('preserves site targets, stable IDs, and historical shift references across renames and archive updates', () => {
  const store = openRecords();
  const siteId = store.db.Sites[0].id;
  const savedShift = structuredClone(store.db.Scheduling[0]);
  commitRecords(store, db => setSiteStaffingTarget(db.Sites[0], '3'));

  commitRecords(store, db => { db.Sites[0].values[0] = 'Renamed warehouse'; });
  for (const archived of [true, false]) {
    commitRecords(store, db => { db.Sites[0].archived = archived; });
    const { db } = openRecords();
    assert.deepEqual(db.Sites[0], {
      id: siteId, values: ['Renamed warehouse'], archived, unresolved: false, dailyStaffingTarget: 3,
    });
    assert.deepEqual(db.Scheduling[0], savedShift);
  }
});

test('rejects invalid input and invalid stored targets without overwriting saved data', () => {
  const store = openRecords();
  commitRecords(store, db => setSiteStaffingTarget(db.Sites[0], '2'));
  const original = saved;

  for (const input of ['-1', '-0', '+1', '1.5', '1e3', '0x10', '1,000', '1\n', ' 2 ', '101', '9007199254740992', 'keep', null, 2]) {
    assert.throws(() => commitRecords(store, db => {
      db.Sites[0].values[0] = 'Failed rename';
      setSiteStaffingTarget(db.Sites[0], input);
    }), /daily staffing target/i);
    assert.equal(saved, original);
    assert.deepEqual(store.db, JSON.parse(original));
  }

  for (const value of [null, undefined, '2', -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
    assert.throws(() => commitRecords(store, db => {
      db.Sites[0].dailyStaffingTarget = value;
    }), /site staffing target/i);
    assert.equal(saved, original);
    assert.deepEqual(store.db, JSON.parse(original));
  }

  const invalid = JSON.parse(original);
  invalid.Sites[0].dailyStaffingTarget = -1;
  saved = JSON.stringify(invalid);
  assert.equal(openRecords().readOnly, true);
  assert.deepEqual(JSON.parse(saved), invalid);
});
