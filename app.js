import {
  addDirectoryRecord, commitRecords, deleteStaffedShift, getRequiredOfficerSlots, getShiftAssignments,
  maxStaffingSlots, officerQualifications, officerStatuses, openRecords, readOfficerQualifications,
  readOfficerStatus, readReference, referenceDirectory, saveStaffedShift, schemas, setOfficerJobTitle,
  setSiteStaffingTarget, unassigned,
} from './records.js';
import { addCalendarDays, getStaffingCoverage, getWeekSchedule, getWeekStart, groupScheduleEntries } from './week-schedule.js';

const descriptions = {
  Overview: 'Live operational overview',
  Officers: 'Employee records',
  Sites: 'Site directory',
  Scheduling: 'Shift coverage and assignments',
  Timekeeping: 'Hours and payroll preparation',
  Reports: 'Incident and activity documentation',
  Performance: 'Evidence-based employee reviews',
  Compliance: 'Certification tracking',
  Patrols: 'Checkpoint activity',
  Contracts: 'Contract economics',
  'Client portal': 'Approved client information',
  'AI assistant': 'Operational summaries',
};
const modules = Object.keys(descriptions);
const roles = ['Management', 'Supervisor', 'Officer', 'Client'];
const entities = { Officers: 'officer', Sites: 'site' };
const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const store = openRecords();
const nav = document.querySelector('#nav');
const content = document.querySelector('#content');
let role = 'Management';
let currentModule = 'Overview';
let editing = null;
const schedule = { view: 'week', unassignedOnly: false, weekStart: currentWeekStart() };
const firstWeek = '0001-01-01';
const lastWeek = getWeekStart('9999-12-31');
const weekFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

document.querySelector('#features').innerHTML = modules.slice(1).map(module => (
  `<div class="card"><h3>${module}</h3><p>${descriptions[module]}</p></div>`
)).join('');
document.querySelector('#pricing').innerHTML = [['Starter', 149, 10], ['Professional', 399, 50], ['Enterprise', 799, 150]]
  .map(([name, price, limit]) => `<div class="card"><h3>${name}</h3><div class="big">$${price}<small>/mo</small></div>
    <p>Up to ${limit} officers · Proposed pricing</p><button data-launch>Try demo</button></div>`).join('');

document.querySelectorAll('[data-launch]').forEach(button => button.addEventListener('click', () => {
  document.querySelector('#site').style.display = 'none';
  document.querySelector('#app').style.display = 'block';
  show('Overview');
}));

function allowedModules() {
  if (role === 'Client') return ['Overview', 'Client portal'];
  if (role === 'Officer') return ['Overview', 'Scheduling', 'Timekeeping', 'Reports', 'Patrols'];
  if (role === 'Supervisor') return modules.filter(module => !['Contracts', 'AI assistant'].includes(module));
  return modules;
}

function show(module) {
  if (!allowedModules().includes(module)) return;
  currentModule = module;
  editing = null;
  nav.innerHTML = `<select aria-label="Demo role">${roles.map(value => (
    `<option ${value === role ? 'selected' : ''}>${value}</option>`
  )).join('')}</select>` + allowedModules().map(value => (
    `<button data-module="${value}" ${module === value ? 'class="active" aria-current="page"' : ''}>${value}</button>`
  )).join('') + '<button data-website>Website</button>';

  const db = store.db;
  let body;
  if (module === 'Overview') {
    const metrics = [
      ['Officers', db.Officers.filter(record => !record.archived).length],
      ['Open shifts', openShiftCount()],
      ['Reports', db.Reports.length],
      ['Reviews', db.Performance.length],
    ];
    body = `<div class="grid">${metrics.map(([label, count]) => (
      `<div class="card"><small>${label}</small><div class="big">${count}</div></div>`
    )).join('')}</div>`;
  } else if (module === 'Client portal') {
    const reports = db.Reports.filter(row => row[2] === 'Approved')
      .map(row => `<p>${esc(row[0].label)}: ${esc(row[1])}</p>`).join('');
    body = `<div class="card"><h3>Approved reports</h3>${reports || 'No approved reports yet.'}</div>`;
  } else if (module === 'AI assistant') {
    body = `<div class="card"><p>Local rule-based briefing (no live AI).</p>
      <button data-action="brief">Generate briefing</button><p id="brief" role="status"></p></div>`;
  } else if (module === 'Scheduling') {
    body = schedulePanel();
  } else {
    body = recordTable(module) + '<div id="record-editor"></div>';
  }
  const warning = store.readOnly
    ? '<p class="error" role="alert">Saved data could not be opened. The sample records below are read-only.</p>' : '';
  content.innerHTML = `<h2>${module}</h2><p>${descriptions[module]} · ${role} demo view</p>${warning}
    <p id="action-error" class="error" role="alert" hidden></p>${body}`;
  if (module === 'Scheduling') renderSchedule();
  if (schemas[module] && !store.readOnly) renderEditor();
}

nav.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.dataset.module) {
    const module = button.dataset.module;
    show(module);
    nav.querySelector('[aria-current="page"]').focus();
  }
  if (button?.hasAttribute('data-website')) location.reload();
});
nav.addEventListener('change', event => {
  role = event.target.value;
  show('Overview');
  nav.querySelector('select').focus();
});

function openShiftCount() {
  return store.db.Scheduling.filter(row => row[1] === null).length;
}

function currentWeekStart() {
  const today = new Date();
  const year = String(today.getFullYear()).padStart(4, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return getWeekStart(`${year}-${month}-${day}`);
}

function schedulePanel() {
  return `<section class="card schedule-panel" aria-label="Schedule controls">
    <div class="schedule-controls">
      <div><label for="schedule-view">Schedule view</label>
        <select id="schedule-view">
          <option value="week" ${schedule.view === 'week' ? 'selected' : ''}>Weekly schedule</option>
          <option value="all" ${schedule.view === 'all' ? 'selected' : ''}>All shifts</option>
        </select></div>
      <div><label for="schedule-assignment">Assignment</label>
        <select id="schedule-assignment">
          <option value="all" ${schedule.unassignedOnly ? '' : 'selected'}>All assignments</option>
          <option value="unassigned" ${schedule.unassignedOnly ? 'selected' : ''}>Unassigned</option>
        </select></div>
      ${store.readOnly ? '' : '<button class="primary" data-action="add-shift">Add shift</button>'}
    </div>
    <div id="schedule-week-nav" class="schedule-week-nav">
      <button data-action="previous-week">Previous week</button>
      <button data-action="current-week">This week</button>
      <button data-action="next-week">Next week</button>
    </div>
    <p id="schedule-status" class="schedule-status" role="status" tabindex="-1"></p>
  </section>
  <details id="staffing-coverage" class="card coverage-panel" open>
    <summary id="coverage-heading">Staffing coverage by day and site</summary>
    <div id="coverage-results"></div>
  </details>
  <div id="schedule-results"></div><div id="record-editor"></div>`;
}

function renderSchedule() {
  const results = content.querySelector('#schedule-results');
  const weekNav = content.querySelector('#schedule-week-nav');
  const coverage = content.querySelector('#staffing-coverage');
  weekNav.hidden = schedule.view !== 'week';
  coverage.hidden = weekNav.hidden;
  if (schedule.view === 'all') {
    results.innerHTML = recordTable('Scheduling', row => !schedule.unassignedOnly || row[1] === null);
    return;
  }

  weekNav.querySelector('[data-action="previous-week"]').disabled = schedule.weekStart === firstWeek;
  weekNav.querySelector('[data-action="next-week"]').disabled = schedule.weekStart === lastWeek;
  const fullWeek = getWeekSchedule(store.db.Scheduling, schedule.weekStart);
  const { days, undated } = schedule.unassignedOnly
    ? getWeekSchedule(store.db.Scheduling, schedule.weekStart, true) : fullWeek;
  const range = weekFormat.formatRange(new Date(days[0].date), new Date(days[6].date));
  coverage.querySelector('#coverage-results').innerHTML = coverageSummary(fullWeek.days, range);
  const daily = days.map(({ date, shifts }, index) => `<section class="schedule-day" aria-labelledby="schedule-day-${index}">
    <h4 id="schedule-day-${index}">${esc(dayFormat.format(new Date(date)))}</h4>
    ${shifts.length ? shiftList(shifts) : '<p>No shifts</p>'}
  </section>`).join('');
  results.innerHTML = `<section class="card" aria-labelledby="schedule-week">
    <h3 id="schedule-week" aria-live="polite">${esc(range)}</h3>${daily}
  </section>${undated.length ? `<section class="card schedule-undated" aria-labelledby="schedule-undated">
    <h3 id="schedule-undated">Undated shifts</h3>${shiftList(undated)}</section>` : ''}`;
}

function coverageSummary(days, range) {
  const { Sites, Officers } = store.db;
  const coverage = getStaffingCoverage(days, Sites, Officers);
  if (!coverage.length) return `<p>No dated shifts for ${esc(range)}.</p>`;

  const nameCounts = new Map();
  for (const site of Sites) {
    const name = site.values[0];
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const rows = coverage.map(({ date, siteId, siteName, assigned, unassigned, unresolved, scheduledOfficers, target, shortfall }) => {
    const location = nameCounts.get(siteName) > 1 ? `${siteName} (${siteId})` : siteName;
    const targetCell = target === null ? '—' : `${scheduledOfficers} of ${target} officers
      ${shortfall > 0
        ? `<small class="coverage-gap">Short ${shortfall} ${shortfall === 1 ? 'officer' : 'officers'}</small>`
        : '<small class="tag coverage-gap">Target met</small>'}`;
    return `<tr><td>${esc(dayFormat.format(new Date(date)))}</td><td>${esc(location)}</td>
      <td>${assigned}</td><td>${unassigned}</td><td>${unresolved}</td><td>${targetCell}</td></tr>`;
  }).join('');
  return `<p>${esc(range)} · All scheduled assignments. Each officer counts once per site per day toward the target.
    Overnight shifts count on each day they cover. Needs review means an older shift has an unresolved officer.</p>
    <div class="scroll coverage-scroll" role="region" aria-labelledby="coverage-heading" tabindex="0">
      <table class="coverage-table"><thead><tr>
        <th scope="col">Day</th><th scope="col">Site</th><th scope="col">Assigned</th>
        <th scope="col">Unassigned</th><th scope="col">Needs review</th>
        <th scope="col">Daily target</th>
      </tr></thead><tbody>${rows}</tbody></table>
    </div>`;
}

function shiftList(shifts) {
  return `<ul class="schedule-shifts">${groupScheduleEntries(shifts).map(({ record, index, officers }) => {
    const [site, , shift] = record;
    return `<li class="schedule-shift">
      <div><strong>${esc(site.label)}</strong>
        <span class="${officers.every(officer => officer === null) ? 'schedule-unassigned' : ''}">${esc(officerSummary(officers))}</span>
        <div>${shiftSummary(shift)}</div>
      </div>
      ${rowActions('Scheduling', record, index)}
    </li>`;
  }).join('')}</ul>`;
}

function officerSummary(officers) {
  const labels = officers.filter(Boolean).map(officer => officer.label);
  const openSlots = officers.length - labels.length;
  if (openSlots) labels.push(officers.length === 1 ? 'Unassigned' : `${openSlots} unassigned`);
  return labels.join(', ');
}

function recordTable(module, include = () => true) {
  const fields = schemas[module];
  const directory = entities[module];
  const detailHeading = { Sites: 'Officers required', Officers: 'Job title' }[module];
  const headings = [...fields, ...(detailHeading ? [detailHeading] : []),
    ...(directory ? ['ID', 'Directory status'] : []), 'Actions'];
  const entries = store.db[module].flatMap((record, index) => include(record) ? [{ record, index }] : []);
  const visible = module === 'Scheduling' ? groupScheduleEntries(entries) : entries;
  const rows = visible.map(({ record, index, officers }) => {
    const values = directory ? record.values : record;
    const cells = fields.map((field, position) => {
      const value = values[position];
      if (module === 'Scheduling' && field === 'Officer') return `<td>${esc(officerSummary(officers))}</td>`;
      if (referenceDirectory(field)) return `<td>${esc(value === null ? 'Unassigned' : value.label)}</td>`;
      if (field === 'Shift') return `<td>${shiftSummary(value)}</td>`;
      if (module === 'Officers' && field === 'Qualifications') return `<td>${esc(value.join(', '))}</td>`;
      return `<td>${esc(value)}</td>`;
    });
    if (module === 'Sites') cells.push(`<td>${esc(record.dailyStaffingTarget ?? 'Not set')}</td>`);
    if (module === 'Officers') cells.push(`<td>${esc(record.jobTitle ?? '')}</td>`);
    if (directory) {
      const status = record.unresolved ? 'Legacy reference' : record.archived ? 'Archived' : 'Available';
      cells.push(`<td>${esc(record.id)}</td>`, `<td>${status}</td>`);
    }
    return `<tr>${cells.join('')}<td>${rowActions(module, record, index)}</td></tr>`;
  }).join('');
  return `<div class="card"><div class="scroll" role="region" aria-label="${module} records" tabindex="0">
    <table><thead><tr>${headings.map(field => `<th scope="col">${field}</th>`).join('')}</tr></thead>
    <tbody>${rows || `<tr><td colspan="${headings.length}">${module === 'Scheduling' ? 'No shifts to display.' : 'No records yet.'}</td></tr>`}</tbody></table></div></div>`;
}

function shiftSummary(shift) {
  if (!shift.start) {
    return `${esc(shift.legacyText)}<small class="shift-note">No dates · Excluded from overlap checks</small>`;
  }
  const time = value => `<time datetime="${esc(value)}">${esc(value.replace('T', ' '))}</time>`;
  const original = shift.legacyText
    ? `<small class="shift-note">Original shift: ${esc(shift.legacyText)}</small>` : '';
  return `${time(shift.start)} to ${time(shift.end)}${original}`;
}

function rowActions(module, record, index) {
  if (store.readOnly || record.unresolved) return '';
  const button = (action, label) => `<button data-action="${action}" data-index="${index}">${label}</button>`;
  const actions = [button('edit', 'Edit')];
  if (module === 'Reports' && role !== 'Officer') actions.unshift(button('approve', 'Approve'));
  if (entities[module]) {
    actions.push(record.archived ? button('restore', 'Restore') : button('archive', 'Archive'));
  } else {
    actions.push(button('delete', 'Delete'));
  }
  return `<div class="row-actions">${actions.join('')}</div>`;
}

function renderEditor(focus = false) {
  const module = currentModule;
  const record = editing === null ? null : store.db[module][editing];
  const previous = entities[module] ? record?.values : record;
  const fields = schemas[module].map((field, index) => {
    if (field === 'Shift') return shiftFields(previous?.[index]);
    if (module === 'Scheduling' && field === 'Officer') return '<div id="shift-officer-fields"></div>';
    if (module === 'Officers' && field === 'Qualifications') return qualificationPicker(previous?.[index]);
    const attributes = `id="entry-f${index}" name="f${index}"`;
    const directory = referenceDirectory(field);
    let control;
    if (directory) {
      control = referenceSelect(module, field, directory, attributes, previous?.[index]);
    } else if (module === 'Officers' && field === 'Status') {
      control = officerStatusSelect(attributes, previous?.[index]);
    } else if (['Original notes', 'Evidence', 'Review draft'].includes(field)) {
      control = `<textarea ${attributes} ${field === 'Review draft' ? '' : 'required'}></textarea>`;
    } else {
      control = `<input ${attributes} required>`;
    }
    return `<label for="entry-f${index}">${field}</label>${control}`;
  }).join('');
  const performance = module === 'Performance' ? `<p>Draft generator uses only supplied evidence.
    Supervisor must verify and approve separately.</p><button type="button" data-action="draft">Generate review template</button>` : '';
  const siteTarget = module === 'Sites' ? staffingRequirementSelect(record?.dailyStaffingTarget) : '';
  const jobTitle = module === 'Officers' ? `<label for="officer-job-title">Job title</label>
    <input id="officer-job-title" name="officer-job-title" maxlength="120" value="${esc(record?.jobTitle)}">` : '';
  const editor = content.querySelector('#record-editor');
  editor.innerHTML = `<section class="card entry-card" aria-labelledby="editor-heading">
    <h3 id="editor-heading">${record ? 'Edit record' : 'Add record'}</h3>
    <form id="entry">${fields}${siteTarget}${jobTitle}${performance}
      <p id="form-error" class="error" role="alert" hidden></p>
      <div class="form-actions"><button class="primary" type="submit">Save record</button>
      ${record ? '<button type="button" data-action="cancel">Cancel</button>' : ''}</div>
    </form></section>`;
  const form = editor.querySelector('form');
  if (previous) {
    schemas[module].forEach((field, index) => {
      if (field === 'Shift' || (module === 'Scheduling' && field === 'Officer')
        || (module === 'Officers' && field === 'Qualifications')) return;
      const value = previous[index];
      if (referenceDirectory(field)) {
        form.elements[`f${index}`].value = value === null ? unassigned : value.id;
      } else {
        form.elements[`f${index}`].value = value ?? '';
      }
    });
  }
  if (module === 'Scheduling') renderShiftOfficers(form);
  if (focus) {
    editor.scrollIntoView({ block: 'nearest' });
    form.elements.f0.focus({ preventScroll: true });
  }
}

function staffingRequirementSelect(target) {
  const options = Array.from({ length: maxStaffingSlots + 1 }, (_, number) =>
    `<option value="${number}" ${target === number ? 'selected' : ''}>${number}</option>`).join('');
  const legacy = target > maxStaffingSlots
    ? `<option value="keep" selected>Keep saved target of ${esc(target)}</option>` : '';
  return `<label for="site-staffing-target">Officers required</label>
    <select id="site-staffing-target" name="site-staffing-target" aria-describedby="staffing-target-help">
      <option value="">Not set</option>${options}${legacy}
    </select>
    <small id="staffing-target-help">Sets the daily staffing target and the number of officer positions on new shifts.
      Choose Not set to skip the target. Sites with no target or a target of zero start with one position.</small>`;
}

function renderShiftOfficers(form) {
  const container = form.querySelector('#shift-officer-fields');
  const selections = [...container.querySelectorAll('select')].map(control => control.value);
  const assignments = getShiftAssignments(store.db.Scheduling, editing);
  const site = store.db.Sites.find(record => record.id === form.elements.f0.value);
  const count = assignments.length || getRequiredOfficerSlots(site);
  const fields = Array.from({ length: count }, (_, position) => {
    const id = `shift-officer-${position + 1}`;
    const previous = assignments[position]?.record[1];
    const control = referenceSelect('Scheduling', 'Officer', 'Officers', `id="${id}" name="shift-officer"`, previous);
    return `<div><label for="${id}">${count === 1 ? 'Officer' : `Officer ${position + 1}`}</label>${control}</div>`;
  }).join('');
  container.innerHTML = count === 1 ? fields : `<fieldset class="shift-officer-group">
    <legend>Officer assignments</legend><div class="shift-officer-grid">${fields}</div></fieldset>`;
  container.querySelectorAll('select').forEach((control, position) => {
    control.value = selections[position] ?? assignments[position]?.record[1]?.id ?? unassigned;
  });
}

function qualificationPicker(selected = []) {
  const choices = [...new Set([...officerQualifications, ...selected])];
  return `<details class="qualification-picker">
    <summary>Qualifications <small id="selected-qualifications" aria-live="polite">${selected.length} selected</small></summary>
    <fieldset><legend>Select all that apply</legend>
      ${choices.map(choice => `<label>
        <input type="checkbox" name="officer-qualification" value="${esc(choice)}" ${selected.includes(choice) ? 'checked' : ''}>
        <span>${esc(choice)}${officerQualifications.includes(choice) ? '' : ' (saved)'}</span>
      </label>`).join('')}
    </fieldset>
  </details>`;
}

function officerStatusSelect(attributes, previous) {
  const choices = previous && !officerStatuses.includes(previous) ? [...officerStatuses, previous] : officerStatuses;
  return `<select ${attributes} required><option value="" disabled selected>Select a status</option>
    ${choices.map(status => `<option value="${esc(status)}">${esc(status)}${officerStatuses.includes(status) ? '' : ' (saved)'}</option>`).join('')}
  </select>`;
}

function shiftFields(shift) {
  const fields = [['start', 'Shift start'], ['end', 'Shift end']].map(([key, label]) => (
    `<div><label for="shift-${key}">${label}</label>
      <input id="shift-${key}" name="shift-${key}" type="datetime-local" required
        min="0001-01-01T00:00" max="9999-12-31T23:59"
        aria-describedby="shift-help" value="${esc(shift?.[key])}"></div>`
  )).join('');
  const legacy = shift && !shift.start
    ? `<p>Original shift: ${esc(shift.legacyText) || 'No description'}</p>` : '';
  return `<div class="shift-dates">${fields}</div>
    <p id="shift-help">Enter local dates and times. For overnight shifts, choose the next date for the end.</p>${legacy}`;
}

function referenceSelect(module, field, directory, attributes, previous) {
  const choices = store.db[directory].filter(record => !record.archived || record.id === previous?.id);
  const names = new Map();
  for (const choice of choices) {
    const name = choice.values[0];
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  const options = choices.map(record => {
    const name = record.values[0];
    let label = name || `Unnamed ${field.toLowerCase()}`;
    if (names.get(name) > 1) label += ` (${record.id})`;
    if (record.unresolved) label += ' (legacy reference)';
    else if (record.archived) label += ' (archived)';
    return `<option value="${esc(record.id)}">${esc(label)}</option>`;
  });
  if (module === 'Scheduling' && field === 'Officer') {
    options.push(`<option value="${unassigned}">Unassigned</option>`);
  }
  const placeholder = options.length ? `Select a ${field.toLowerCase()}` : `No active ${directory.toLowerCase()} available`;
  return `<select ${attributes} required><option value="" disabled selected>${placeholder}</option>${options.join('')}</select>`;
}

function displayError(id, error) {
  const element = document.querySelector(id);
  element.textContent = error.message;
  element.hidden = false;
}

content.addEventListener('change', event => {
  if (currentModule === 'Scheduling' && event.target.id === 'entry-f0') {
    renderShiftOfficers(event.target.form);
    return;
  }
  if (event.target.name === 'officer-qualification') {
    const count = event.target.form.querySelectorAll('input[name="officer-qualification"]:checked').length;
    event.target.form.querySelector('#selected-qualifications').textContent = `${count} selected`;
    return;
  }
  if (event.target.id === 'schedule-view') {
    schedule.view = event.target.value;
  } else if (event.target.id === 'schedule-assignment') {
    schedule.unassignedOnly = event.target.value === 'unassigned';
  } else {
    return;
  }
  content.querySelector('#schedule-status').textContent = '';
  renderSchedule();
});

content.addEventListener('submit', event => {
  if (event.target.id !== 'entry') return;
  event.preventDefault();
  const form = event.target;
  const module = currentModule;
  const index = editing;
  let savedShifts;
  try {
    commitRecords(store, db => {
      if (module === 'Scheduling') {
        const assignments = getShiftAssignments(db.Scheduling, index);
        const site = readReference(db, 'Sites', 'Site', module, form.elements.f0.value, assignments[0]?.record[0]);
        const officers = new FormData(form).getAll('shift-officer').map((value, position) =>
          readReference(db, 'Officers', 'Officer', module, value, assignments[position]?.record[1]));
        savedShifts = saveStaffedShift(db, index, site, officers, form.elements['shift-start'].value,
          form.elements['shift-end'].value);
        return;
      }
      const record = index === null ? null : db[module][index];
      const previous = entities[module] ? record?.values : record;
      const values = [...(previous ?? [])];
      schemas[module].forEach((field, position) => {
        if (module === 'Officers' && field === 'Qualifications') {
          const selected = new FormData(form).getAll('officer-qualification');
          values[position] = readOfficerQualifications(selected, previous?.[position]);
          return;
        }
        const input = form.elements[`f${position}`].value;
        if (module === 'Officers' && field === 'Status') {
          values[position] = readOfficerStatus(input, previous?.[position]);
          return;
        }
        const directory = referenceDirectory(field);
        if (directory) {
          values[position] = readReference(db, directory, field, module, input, previous?.[position]);
          return;
        }
        if (field !== 'Review draft' && !input.trim() && input !== previous?.[position]) {
          throw new Error(`Enter a value for ${field.toLowerCase()}.`);
        }
        values[position] = field === 'Name' && input !== previous?.[position] ? input.trim() : input;
      });

      if (entities[module]) {
        const entry = record ?? addDirectoryRecord(db, module, values);
        if (record) record.values = values;
        if (module === 'Sites') setSiteStaffingTarget(entry, form.elements['site-staffing-target'].value);
        if (module === 'Officers') setOfficerJobTitle(entry, form.elements['officer-job-title'].value);
      } else if (record) {
        db[module][index] = values;
      } else {
        db[module].push(values);
      }
    });
    if (savedShifts && schedule.view === 'week') {
      const { days } = getWeekSchedule(savedShifts, schedule.weekStart, false);
      if (!days.some(day => day.shifts.length)) schedule.weekStart = getWeekStart(savedShifts[0][2].start.slice(0, 10));
    }
    show(module);
    if (savedShifts) {
      const status = content.querySelector('#schedule-status');
      status.textContent = schedule.unassignedOnly && savedShifts.every(row => row[1] !== null)
        ? 'Shift saved. It is hidden by the Unassigned filter.' : 'Shift saved.';
      status.focus();
    }
  } catch (error) {
    displayError('#form-error', error);
  }
});

content.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action } = button.dataset;
  const index = Number(button.dataset.index);
  const module = currentModule;
  if (action === 'add-shift') {
    if (editing !== null) {
      editing = null;
      renderEditor();
    }
    content.querySelector('#entry-f0').focus();
    return;
  }
  if (action === 'previous-week' || action === 'next-week' || action === 'current-week') {
    schedule.weekStart = action === 'current-week' ? currentWeekStart()
      : addCalendarDays(schedule.weekStart, action === 'previous-week' ? -7 : 7);
    renderSchedule();
    const status = content.querySelector('#schedule-status');
    status.textContent = `Showing ${content.querySelector('#schedule-week').textContent}.`;
    return;
  }
  if (action === 'edit' || action === 'cancel') {
    editing = action === 'edit' ? index : null;
    renderEditor(true);
    return;
  }
  if (action === 'brief') {
    const drafts = store.db.Reports.filter(row => row[2] === 'Draft').length;
    document.querySelector('#brief').textContent = `There are ${openShiftCount()} open shifts and ${drafts} draft reports awaiting review.`;
    return;
  }
  if (action === 'draft') {
    const form = document.querySelector('#entry');
    const officer = form.elements.f0;
    if (!officer.reportValidity() || !form.elements.f1.reportValidity()) return;
    const previous = editing === null ? null : store.db.Performance[editing][0];
    try {
      const name = readReference(store.db, 'Officers', 'Officer', module, officer.value, previous).label;
      form.elements.f2.value = `Performance review for ${name}
Documented observations: ${form.elements.f1.value}
Supervisor assessment: [verify evidence and enter rating]
Development goals: [agree measurable goals]
Status: Draft; not approved.`;
      form.querySelector('#form-error').hidden = true;
    } catch (error) {
      displayError('#form-error', error);
    }
    return;
  }
  if (action === 'delete') {
    const grouped = module === 'Scheduling' && getShiftAssignments(store.db.Scheduling, index).length > 1;
    if (!confirm(grouped ? 'Delete this shift and all its officer positions?' : 'Delete record?')) return;
  }

  try {
    commitRecords(store, db => {
      const record = db[module][index];
      if (action === 'approve') record[2] = 'Approved';
      if (action === 'delete') {
        if (module === 'Scheduling') deleteStaffedShift(db, index);
        else db[module].splice(index, 1);
      }
      if (action === 'archive' || action === 'restore') record.archived = action === 'archive';
    });
    show(module);
  } catch (error) {
    displayError('#action-error', error);
  }
});
