const storageKey = 'sentinel';
const schemaVersion = 4;
const maxJobTitleLength = 120;
export const maxStaffingSlots = 100;
export const unassigned = 'unassigned';
export const officerStatuses = ['Active', 'Inactive', 'On Leave', 'Suspended', 'Terminated'];
export const officerQualifications = ['Armed', 'Unarmed', 'AED/First Aid', 'CPR'];

export const schemas = {
  Officers: ['Name', 'Qualifications', 'Status'],
  Sites: ['Name'],
  Scheduling: ['Site', 'Officer', 'Shift'],
  Timekeeping: ['Officer', 'Hours', 'Approval'],
  Reports: ['Site', 'Original notes', 'Status'],
  Compliance: ['Officer', 'Certification', 'Expiry date'],
  Patrols: ['Site', 'Checkpoint', 'Status'],
  Contracts: ['Client', 'Hourly billing rate', 'Hourly loaded cost'],
  Performance: ['Officer', 'Evidence', 'Review draft'],
};

export function referenceDirectory(field) {
  return { Site: 'Sites', Officer: 'Officers' }[field];
}

function isDirectory(module) {
  return module === 'Sites' || module === 'Officers';
}

function demoRecords() {
  return {
    Officers: [['James Miller', 'Armed', 'Active'], ['Sarah Chen', 'Unarmed', 'Active']],
    Scheduling: [['Warehouse A', 'James Miller', '06:00–14:00'], ['Office B', 'Unassigned', '14:00–22:00']],
    Timekeeping: [['James Miller', '8', 'Pending']],
    Reports: [['Warehouse A', 'Routine patrol completed', 'Draft']],
    Compliance: [['James Miller', 'Armed certification', '2027-03-01']],
    Patrols: [['Warehouse A', 'North entrance', 'Completed']],
    Contracts: [['Warehouse A', '38', '28']],
    Performance: [],
  };
}

export function addDirectoryRecord(db, directory, values, unresolved = false) {
  const ids = new Set([...db.Sites, ...db.Officers].map(record => record.id));
  const prefix = directory === 'Sites' ? 'site' : 'officer';
  let number = ids.size + 1;
  while (ids.has(`${prefix}-${number}`)) number += 1;
  const record = { id: `${prefix}-${number}`, values, archived: unresolved, unresolved };
  db[directory].push(record);
  return record;
}

function isValidSiteStaffingTarget(target) {
  return Number.isSafeInteger(target) && target >= 0;
}

export function getRequiredOfficerSlots(site) {
  return Math.min(maxStaffingSlots, Math.max(1, site?.dailyStaffingTarget ?? 1));
}

export function setSiteStaffingTarget(site, input) {
  if (input === '') {
    delete site.dailyStaffingTarget;
    return;
  }
  if (input === 'keep' && isValidSiteStaffingTarget(site.dailyStaffingTarget)
    && site.dailyStaffingTarget > maxStaffingSlots) return;

  const target = typeof input === 'string' && !/\D/.test(input) ? Number(input) : NaN;
  if (!isValidSiteStaffingTarget(target) || target > maxStaffingSlots) {
    throw new Error(`Enter a whole daily staffing target from 0 to ${maxStaffingSlots}, or leave it blank to clear.`);
  }
  site.dailyStaffingTarget = target;
}

function isValidOfficerJobTitle(title) {
  return typeof title === 'string' && title.length > 0 && title.length <= maxJobTitleLength && title === title.trim();
}

export function setOfficerJobTitle(record, input) {
  const title = typeof input === 'string' ? input.trim() : null;
  if (title === '') {
    delete record.jobTitle;
    return;
  }
  if (!isValidOfficerJobTitle(title)) {
    throw new Error(`Job title must be ${maxJobTitleLength} characters or fewer.`);
  }
  record.jobTitle = title;
}

function migrateLegacy(legacy) {
  if (typeof legacy !== 'object' || legacy === null || Array.isArray(legacy)) {
    throw new Error('Unsupported legacy database');
  }
  const db = { ...legacy, Sites: [], Officers: [] };
  const rows = module => {
    const saved = legacy[module] ?? [];
    if (!Array.isArray(saved) || !saved.every(row => Array.isArray(row))) {
      throw new Error('Unsupported legacy records');
    }
    return saved;
  };
  const siteRows = legacy.Sites == null ? [...new Set(['Scheduling', 'Reports', 'Patrols']
    .flatMap(module => rows(module).map(row => row[0]))
    .filter(name => typeof name === 'string' && name.trim()))].map(name => [name]) : rows('Sites');

  for (const values of siteRows) addDirectoryRecord(db, 'Sites', values);
  for (const values of rows('Officers')) {
    const record = addDirectoryRecord(db, 'Officers', values);
    record.archived = String(values[2]).trim().toLowerCase() === 'archived';
  }

  const unresolved = { Sites: new Map(), Officers: new Map() };
  for (const [module, fields] of Object.entries(schemas)) {
    if (isDirectory(module)) continue;

    db[module] = rows(module).map(row => {
      const values = [...row];
      fields.forEach((field, index) => {
        const directory = referenceDirectory(field);
        if (!directory) return;

        const label = row[index] ?? '';
        if (module === 'Scheduling' && field === 'Officer' && label === 'Unassigned') {
          values[index] = null;
          return;
        }

        const matches = db[directory].filter(record => !record.unresolved && record.values[0] === label);
        let record = matches.length === 1 ? matches[0] : unresolved[directory].get(label);
        if (!record) {
          record = addDirectoryRecord(db, directory, [label], true);
          unresolved[directory].set(label, record);
        }
        values[index] = { id: record.id, label };
      });
      return values;
    });
  }
  return { ...db, schemaVersion: 1 };
}

function migrateShifts(db) {
  return {
    ...db,
    schemaVersion: 2,
    Scheduling: db.Scheduling.map(row => {
      if (!Array.isArray(row)) throw new Error('Unsupported legacy shift');
      const values = [...row];
      values[2] = { legacyText: row[2] ?? '' };
      return values;
    }),
  };
}

function migrateQualifications(value) {
  if (value == null || value === '') return [];
  if (typeof value !== 'string') throw new Error('Unsupported legacy officer qualifications');

  const tokens = value.split(/[,;]/).map(token => token.trim());
  if (tokens.length > 1 && tokens.every(token => officerQualifications.includes(token))) {
    return [...new Set(tokens)];
  }
  return [value];
}

function migrateOfficerDetails(db) {
  return {
    ...db,
    schemaVersion: 3,
    Officers: db.Officers.map(record => {
      const [name, qualification, status, ...extra] = record.values;
      return { ...record, values: [name, migrateQualifications(qualification), status ?? '', ...extra] };
    }),
  };
}

function migrateRecords(db) {
  if (db && !Object.hasOwn(db, 'schemaVersion')) db = migrateLegacy(db);
  if (db?.schemaVersion === 1) db = migrateShifts(db);
  if (db?.schemaVersion === 2) db = migrateOfficerDetails(db);
  if (db?.schemaVersion === 3) db = { ...db, schemaVersion: 4 };
  return db;
}

export function readOfficerQualifications(selections, previous = []) {
  if (!Array.isArray(selections) || !selections.length) throw new Error('Select at least one qualification.');
  const selected = [...new Set(selections)];
  const allowed = new Set([...officerQualifications, ...previous]);
  if (!selected.every(value => typeof value === 'string' && value.trim() && allowed.has(value))) {
    throw new Error('Choose qualifications from the list.');
  }
  return selected;
}

export function readOfficerStatus(selection, previous) {
  if (typeof selection !== 'string' || !selection.trim()
    || (!officerStatuses.includes(selection) && selection !== previous)) {
    throw new Error('Choose a status from the list.');
  }
  return selection;
}

function isValidOfficerDetails(values) {
  const [, qualifications, status] = values;
  if (!Array.isArray(qualifications) || typeof status !== 'string') return false;
  const unique = new Set(qualifications);
  return unique.size === qualifications.length && [...unique].every(value => typeof value === 'string');
}

export function isShiftTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    || value.startsWith('0000')) return false;

  // Round-trip the calendar components without using the browser's time zone.
  const date = new Date(`${value}Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 16) === value;
}

function isValidShift(shift) {
  if (!shift || typeof shift !== 'object' || Array.isArray(shift)) return false;
  const hasLegacyText = Object.hasOwn(shift, 'legacyText');
  const hasStaffingGroup = Object.hasOwn(shift, 'staffingGroup');
  if (hasLegacyText && typeof shift.legacyText !== 'string') return false;
  if (hasStaffingGroup && (typeof shift.staffingGroup !== 'string' || !shift.staffingGroup.trim())) return false;
  if (!Object.hasOwn(shift, 'start') && !Object.hasOwn(shift, 'end')) return hasLegacyText && !hasStaffingGroup;
  return isShiftTime(shift.start) && isShiftTime(shift.end) && shift.start < shift.end;
}

export function getShiftAssignments(rows, index) {
  const record = index === null ? undefined : rows[index];
  if (!record) return [];
  const group = record[2].staffingGroup;
  if (!group) return [{ record, index }];

  const assignments = [];
  rows.forEach((row, position) => {
    if (row[2].staffingGroup === group) assignments.push({ record: row, index: position });
  });
  return assignments;
}

function nextStaffingGroup(rows) {
  const groups = new Set(rows.map(row => row[2].staffingGroup));
  let number = rows.length + 1;
  while (groups.has(`staffing-${number}`)) number += 1;
  return `staffing-${number}`;
}

function getOriginalShiftSlots(assignments, origins, size) {
  if (origins === undefined) return assignments;
  if (!Array.isArray(origins) || origins.length !== size) {
    throw new Error('Each submitted officer slot needs a valid source or a new slot.');
  }

  const used = new Set();
  const slots = Array.from(origins, origin => {
    if (origin === null) return null;
    if (!Number.isInteger(origin) || origin < 0 || origin >= assignments.length || used.has(origin)) {
      throw new Error('Each retained officer slot must refer to a different saved slot.');
    }
    used.add(origin);
    return assignments[origin];
  });
  if (assignments.some(({ record }, position) => record[1] !== null && !used.has(position))) {
    throw new Error('Set the officer to Unassigned and save before removing that slot.');
  }
  return slots;
}

export function saveStaffedShift(db, index, site, officers, start, end, slotOrigins) {
  if (!isShiftTime(start)) throw new Error('Enter a valid shift start date and time.');
  if (!isShiftTime(end)) throw new Error('Enter a valid shift end date and time.');
  if (end <= start) throw new Error('Shift end must be after the start. For overnight shifts, choose the next date.');

  const assignments = getShiftAssignments(db.Scheduling, index);
  if (index !== null && !assignments.length) throw new Error('The shift could not be found.');
  const siteRecord = db.Sites.find(record => record.id === site?.id);
  if (!siteRecord || typeof site.label !== 'string'
    || (siteRecord.archived && siteRecord.id !== assignments[0]?.record[0].id)) {
    throw new Error('Choose a saved site from the list.');
  }

  const required = index === null ? getRequiredOfficerSlots(siteRecord) : assignments.length;
  if (index !== null && slotOrigins !== undefined) {
    if (!Array.isArray(officers) || officers.length < 1 || officers.length > maxStaffingSlots) {
      throw new Error(`A shift needs between 1 and ${maxStaffingSlots} officer slots.`);
    }
  } else if (!Array.isArray(officers) || officers.length !== required) {
    throw new Error(`This shift requires ${required} officer ${required === 1 ? 'slot' : 'slots'}.`);
  }
  const previousSlots = getOriginalShiftSlots(assignments, slotOrigins, officers.length);

  const officerRecords = new Map(db.Officers.map(record => [record.id, record]));
  const officerIds = new Set();
  for (const [position, officer] of officers.entries()) {
    if (officer === null) continue;
    const record = officerRecords.get(officer?.id);
    if (!record || typeof officer.label !== 'string'
      || (record.archived && record.id !== previousSlots[position]?.record[1]?.id)) {
      throw new Error(`Choose a saved officer or Unassigned for slot ${position + 1}.`);
    }
    if (officerIds.has(record.id)) throw new Error('Assign each officer to only one slot in a shift.');
    officerIds.add(record.id);
  }

  if (officerIds.size) {
    const edited = new Set(assignments.map(assignment => assignment.index));
    // Fixed-width civil timestamps sort in time order. An end may equal the next start.
    const conflict = db.Scheduling.find(([, assigned, shift], otherIndex) => (
      !edited.has(otherIndex) && officerIds.has(assigned?.id) && shift.start
      && start < shift.end && shift.start < end
    ));
    if (conflict) {
      const [conflictSite, officer, shift] = conflict;
      throw new Error(`${officer.label} already has an overlapping shift at ${conflictSite.label} from ${shift.start.replace('T', ' ')} to ${shift.end.replace('T', ' ')}.`);
    }
  }

  const group = officers.length > 1
    ? assignments[0]?.record[2].staffingGroup ?? nextStaffingGroup(db.Scheduling) : undefined;
  const records = officers.map((officer, position) => {
    const previous = previousSlots[position]?.record;
    const shift = { ...previous?.[2], start, end };
    if (group) shift.staffingGroup = group;
    else delete shift.staffingGroup;
    return [site, officer, shift, ...(previous?.slice(3) ?? [])];
  });
  if (index === null) {
    db.Scheduling.push(...records);
  } else {
    assignments.slice(0, records.length).forEach((assignment, position) => {
      db.Scheduling[assignment.index] = records[position];
    });
    for (const assignment of assignments.slice(records.length).reverse()) {
      db.Scheduling.splice(assignment.index, 1);
    }
    if (records.length > assignments.length) {
      db.Scheduling.splice(assignments.at(-1).index + 1, 0, ...records.slice(assignments.length));
    }
  }
  return records;
}

export function saveShift(db, index, [site, officer], start, end) {
  saveStaffedShift(db, index, site, [officer], start, end);
}

export function deleteStaffedShift(db, index) {
  const assignments = getShiftAssignments(db.Scheduling, index);
  for (const assignment of assignments.reverse()) db.Scheduling.splice(assignment.index, 1);
}

function hasValidStaffingGroups(rows) {
  const groups = new Map();
  for (const [site, officer, shift] of rows) {
    if (!shift.staffingGroup) continue;
    if (!groups.has(shift.staffingGroup)) {
      groups.set(shift.staffingGroup, {
        siteId: site.id, start: shift.start, end: shift.end, size: 0, officerIds: new Set(),
      });
    }
    const group = groups.get(shift.staffingGroup);
    if (group.siteId !== site.id || group.start !== shift.start || group.end !== shift.end
      || group.size === maxStaffingSlots || group.officerIds.has(officer?.id)) return false;
    group.size += 1;
    if (officer) group.officerIds.add(officer.id);
  }
  return [...groups.values()].every(group => group.size > 1);
}

function isValidDatabase(db) {
  if (!db || db.schemaVersion !== schemaVersion) return false;
  if (!Object.keys(schemas).every(module => Array.isArray(db[module]))) return false;

  const ids = new Set();
  const directories = {};
  for (const module of ['Sites', 'Officers']) {
    directories[module] = new Set();
    const idPattern = module === 'Sites' ? /^site-[1-9]\d*$/ : /^officer-[1-9]\d*$/;
    for (const record of db[module]) {
      if (!record || typeof record.id !== 'string' || !idPattern.test(record.id) || ids.has(record.id)
        || !Array.isArray(record.values) || typeof record.values[0] !== 'string'
        || typeof record.archived !== 'boolean'
        || typeof record.unresolved !== 'boolean' || (record.unresolved && !record.archived)) return false;
      if (module === 'Officers' && !isValidOfficerDetails(record.values)) return false;
      if (module === 'Officers' && Object.hasOwn(record, 'jobTitle') && !isValidOfficerJobTitle(record.jobTitle)) return false;
      if (module === 'Sites' && Object.hasOwn(record, 'dailyStaffingTarget')
        && !isValidSiteStaffingTarget(record.dailyStaffingTarget)) return false;
      ids.add(record.id);
      directories[module].add(record.id);
    }
  }

  for (const [module, fields] of Object.entries(schemas)) {
    if (isDirectory(module)) continue;
    const valid = db[module].every(row => Array.isArray(row) && fields.every((field, index) => {
      if (module === 'Scheduling' && field === 'Shift') return isValidShift(row[index]);
      const directory = referenceDirectory(field);
      if (!directory) return true;
      const value = row[index];
      if (module === 'Scheduling' && field === 'Officer' && value === null) return true;
      return value && typeof value.label === 'string' && directories[directory].has(value.id);
    }));
    if (!valid) return false;
  }
  return hasValidStaffingGroups(db.Scheduling);
}

export function openRecords() {
  let raw;
  try {
    raw = localStorage.getItem(storageKey);
    const saved = raw === null ? demoRecords() : JSON.parse(raw);
    const db = migrateRecords(saved);
    if (!isValidDatabase(db)) throw new Error('Unsupported local data');
    return { db, raw, readOnly: false };
  } catch {
    return { db: migrateRecords(demoRecords()), raw, readOnly: true };
  }
}

export function commitRecords(store, change) {
  if (store.readOnly) throw new Error('Saved data is unavailable. This demo is read-only.');
  const db = structuredClone(store.db);
  change(db);
  if (!isValidDatabase(db)) throw new Error('This change would leave an invalid record reference, shift, staffing group, officer entry, or site staffing target.');

  let raw;
  try {
    raw = localStorage.getItem(storageKey);
  } catch {
    throw new Error('Browser storage is unavailable. The change was not saved.');
  }
  if (raw !== store.raw) throw new Error('Saved records changed in another tab. Reload before making changes.');

  const updated = JSON.stringify(db);
  try {
    localStorage.setItem(storageKey, updated);
  } catch {
    throw new Error('Browser storage could not save this change. Check available space and storage permissions.');
  }
  store.db = db;
  store.raw = updated;
}

export function readReference(db, directory, field, module, selection, previous) {
  if (module === 'Scheduling' && field === 'Officer' && selection === unassigned) return null;
  if (previous && selection === previous.id) return previous;
  const record = db[directory].find(entry => entry.id === selection && !entry.archived);
  if (!record) throw new Error(`Choose a saved ${field.toLowerCase()} from the list.`);
  return { id: record.id, label: record.values[0] };
}
