# Changelog

## Unreleased

- Redesigned the weekly schedule as a site-by-day board. Move an existing shift with drag-and-drop or the Move dialog.
- Added resizing for saved shifts. Positions can be removed after their officer field is saved as Unassigned.
- Added a site staffing dropdown with values up to 100. New shifts offer an officer dropdown for each required position, with group editing and conflict checks.
- Added an optional job title to Officer Management.
- Added optional daily staffing targets to site records. The weekly summary flags days below target, including days without shifts, and counts each assigned officer once per site and day.
- Added a weekly staffing summary by day and site for assigned, unassigned, and unresolved shifts.
- Added an officer status dropdown and a multi-select qualifications dropdown. Existing saved values are preserved during migration.
- Added a Monday–Sunday schedule, week navigation, and an Unassigned filter for both weekly and all-shift views. Shift assignments use saved Site and Officer dropdowns.
- Kept overnight shifts visible on every day they cover and undated shifts available for editing.
- Added a Sites directory and archive and restore actions for sites and officers.
- Replaced free-text Site and Officer fields with validated saved-record dropdowns. Scheduling retains an Unassigned option.
- Added stable directory IDs and a migration that preserves historical names and existing records, including unresolved legacy references.
- Fixed demo role switching and stale edit state after navigation and record actions.
- Improved mobile form controls and documented the prototype, migration, roadmap, and Pages workflow.
- Added date and time controls for shift starts and ends, with support for overnight shifts and same-officer conflict checks across sites.
- Preserved older shift descriptions during migration. Undated shifts can be edited to add dates and enter overlap checks.
