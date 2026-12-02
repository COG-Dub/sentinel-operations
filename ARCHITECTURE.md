# Architecture

## Current prototype

GitHub Pages serves static assets. `index.html` contains the landing page, application shell, and responsive styles. `app.js` handles rendering, role navigation, and forms. `records.js` owns schemas, migration, identifier allocation, reference validation, and local storage writes. The prototype has no server or external runtime dependencies.

## Local records and migration

The `sentinel` local storage key contains one JSON document. The current schema version is `4`. Sites and Officers directory entries contain a stable ID, field values, and archive state. Officer records can also hold an optional job title. Operational rows remain arrays. A Site or Officer reference holds a directory ID and a snapshot of the recorded label. An unassigned position stores a null Officer reference.

On load, unversioned databases retain their known records and additional data. If a Sites directory has never been created, it is inferred from existing schedules, reports, and patrols. Exact names with a unique directory match are linked to that ID. Historical values with missing or ambiguous matches are linked to archived legacy entries with their original labels. Those legacy entries cannot be assigned to new records. An operator can edit the historical record and explicitly select an active entry. The original saved payload is retained until a successful change persists the migrated database.

Archiving is reversible for saved directory entries. Archived entries remain selectable only where already referenced. Renaming a directory entry updates the choices for future assignments. An unchanged reference keeps its original label when a historical record is saved. Write validation rejects unknown IDs, wrong-directory references, and duplicate directory IDs. The app checks for intervening changes in another tab before saving, although local storage offers no transaction across tabs. Unreadable or unsupported saved data opens a read-only sample view and is left in storage.

Version `3` stores officer qualifications as an array. Older unrecognized qualifications and employment statuses remain selectable when editing the original officer. New entries use the built-in choices. Employment status and qualifications record information about an officer. Directory availability is controlled by its own archive state.

## Scheduling

Version `2` preserves original free-text shift descriptions as `legacyText`. Both unversioned and version `1` databases migrate without assigning dates to old shifts. Saving an edited shift requires valid start and end values, and retains any original description.

Dated shifts use minute-precision local date and time strings with an explicit end date. Validation compares ranges using a shared wall clock, requires the end to be later than the start, and checks overlap by officer ID across sites. A shift that ends exactly when another begins is allowed. Undated and unassigned rows do not enter conflict checks. Before supporting multiple time zones or elapsed-time calculations, the model will need site time zones and explicit handling of daylight-saving transitions.

Version `4` groups positions on a shift using a shared ID. Each position has its own assignment row linked to the same site and time range. The app validates and writes all positions in one change. Weekly and all-shift views display grouped positions together. Group edits can add new positions or remove positions that were saved as unassigned. Group deletion removes all its positions.

`week-schedule.js` groups saved shifts into a Monday–Sunday board by site without modifying storage. A shift appears on every day its time range intersects. A shift ending at midnight belongs to the preceding day. The Unassigned filter uses the null officer reference for both dated and undated rows. Drag-and-drop and the Move dialog calculate a new local date range while retaining the original start time and duration. Both use the existing group write path and overlap validation.

The staffing summary uses all dated shifts in the week and groups by stable site ID, displaying the current site name. It counts shifts assigned to a known officer, unassigned shifts, and shifts with unresolved historical references separately.

Sites may have a `dailyStaffingTarget` containing a nonnegative integer. The site editor offers 0 through 100, and any larger value saved by an older version can be retained. An omitted field disables target evaluation. New shifts use the site's target as the position count, within the range of 1 to 100. Active sites with targets get a summary row for each supported date, including days without shifts. The shortfall is the target minus the count of distinct assigned officer IDs at that site on that date, with a floor of zero. Archived sites retain their targets and are excluded from target evaluation. The summary measures daily scheduled headcount and does not model hourly coverage or attendance.

## Production boundary

The role switcher demonstrates navigation only. The client view exposes approved sample reports from the same local dataset. Local storage provides no tenant isolation, authentication, backup, secure document storage, or audit trail. Use fictional data. Report and performance text are local templates or rule-based features. There is no live AI.

Before introducing production data, move storage behind authenticated server-side APIs and enforce tenant and role boundaries independently of the UI. Evaluate a modular TypeScript application and PostgreSQL with tenant-scoped policies and audited access. Production scheduling, wage calculations, and financial metrics need deterministic rules. Any future AI workflow requires scoped retrieval, evidence attribution, and human approval for consequential actions.
