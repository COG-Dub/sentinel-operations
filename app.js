import {
  addDirectoryRecord, commitRecords, openRecords, readReference, referenceDirectory, saveShift, schemas, unassigned,
} from './records.js';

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
  } else {
    body = recordTable(module) + '<div id="record-editor"></div>';
  }
  const warning = store.readOnly
    ? '<p class="error" role="alert">Saved data could not be opened. The sample records below are read-only.</p>' : '';
  content.innerHTML = `<h2>${module}</h2><p>${descriptions[module]} · ${role} demo view</p>${warning}
    <p id="action-error" class="error" role="alert" hidden></p>${body}`;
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

function recordTable(module) {
  const fields = schemas[module];
  const directory = entities[module];
  const headings = [...fields, ...(directory ? ['ID', 'Directory status'] : []), 'Actions'];
  const rows = store.db[module].map((record, index) => {
    const values = directory ? record.values : record;
    const cells = fields.map((field, position) => {
      const value = values[position];
      if (referenceDirectory(field)) return `<td>${esc(value === null ? 'Unassigned' : value.label)}</td>`;
      if (field === 'Shift') return `<td>${shiftSummary(value)}</td>`;
      return `<td>${esc(value)}</td>`;
    });
    if (directory) {
      const status = record.unresolved ? 'Legacy reference' : record.archived ? 'Archived' : 'Available';
      cells.push(`<td>${esc(record.id)}</td>`, `<td>${status}</td>`);
    }
    return `<tr>${cells.join('')}<td>${rowActions(module, record, index)}</td></tr>`;
  }).join('');
  return `<div class="card"><div class="scroll" role="region" aria-label="${module} records" tabindex="0">
    <table><thead><tr>${headings.map(field => `<th scope="col">${field}</th>`).join('')}</tr></thead>
    <tbody>${rows || `<tr><td colspan="${headings.length}">No records yet.</td></tr>`}</tbody></table></div></div>`;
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
    const attributes = `id="entry-f${index}" name="f${index}"`;
    const directory = referenceDirectory(field);
    let control;
    if (directory) {
      control = referenceSelect(module, field, directory, attributes, previous?.[index]);
    } else if (['Original notes', 'Evidence', 'Review draft'].includes(field)) {
      control = `<textarea ${attributes} ${field === 'Review draft' ? '' : 'required'}></textarea>`;
    } else {
      control = `<input ${attributes} required>`;
    }
    return `<label for="entry-f${index}">${field}</label>${control}`;
  }).join('');
  const performance = module === 'Performance' ? `<p>Draft generator uses only supplied evidence.
    Supervisor must verify and approve separately.</p><button type="button" data-action="draft">Generate review template</button>` : '';
  const editor = content.querySelector('#record-editor');
  editor.innerHTML = `<section class="card entry-card" aria-labelledby="editor-heading">
    <h3 id="editor-heading">${record ? 'Edit record' : 'Add record'}</h3>
    <form id="entry">${fields}${performance}
      <p id="form-error" class="error" role="alert" hidden></p>
      <div class="form-actions"><button class="primary" type="submit">Save record</button>
      ${record ? '<button type="button" data-action="cancel">Cancel</button>' : ''}</div>
    </form></section>`;
  const form = editor.querySelector('form');
  if (previous) {
    schemas[module].forEach((field, index) => {
      if (field === 'Shift') return;
      const value = previous[index];
      if (referenceDirectory(field)) {
        form.elements[`f${index}`].value = value === null ? unassigned : value.id;
      } else {
        form.elements[`f${index}`].value = value ?? '';
      }
    });
  }
  if (focus) {
    editor.scrollIntoView({ block: 'nearest' });
    form.elements.f0.focus({ preventScroll: true });
  }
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

content.addEventListener('submit', event => {
  if (event.target.id !== 'entry') return;
  event.preventDefault();
  const form = event.target;
  const module = currentModule;
  const index = editing;
  try {
    commitRecords(store, db => {
      const record = index === null ? null : db[module][index];
      const previous = entities[module] ? record?.values : record;
      const values = [...(previous ?? [])];
      schemas[module].forEach((field, position) => {
        if (field === 'Shift') return;
        const input = form.elements[`f${position}`].value;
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

      if (module === 'Scheduling') {
        saveShift(db, index, values, form.elements['shift-start'].value, form.elements['shift-end'].value);
      } else if (entities[module]) {
        if (record) record.values = values;
        else addDirectoryRecord(db, module, values);
      } else if (record) {
        db[module][index] = values;
      } else {
        db[module].push(values);
      }
    });
    show(module);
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
  if (action === 'delete' && !confirm('Delete record?')) return;

  try {
    commitRecords(store, db => {
      const record = db[module][index];
      if (action === 'approve') record[2] = 'Approved';
      if (action === 'delete') db[module].splice(index, 1);
      if (action === 'archive' || action === 'restore') record.archived = action === 'archive';
    });
    show(module);
  } catch (error) {
    displayError('#action-error', error);
  }
});
