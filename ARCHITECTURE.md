# Architecture

## Current prototype

GitHub Pages serves static assets. `index.html` contains the landing page, application shell, and responsive styles. `app.js` handles rendering, role navigation, and forms. `records.js` owns schemas, migration, identifier allocation, reference validation, and local storage writes. The prototype has no server or external runtime dependencies.

## Local records and migration

The `sentinel` local storage key contains one JSON document. The first explicit schema version is `1`. Sites and Officers directory entries contain a stable ID, field values, and archive state. Operational rows remain arrays. A Site or Officer reference holds a directory ID and a snapshot of the recorded label. An unassigned shift stores a null Officer reference.

On load, unversioned databases retain their known records and additional data. If a Sites directory has never been created, it is inferred from existing schedules, reports, and patrols. Exact names with a unique directory match are linked to that ID. Historical values with missing or ambiguous matches are linked to archived legacy entries with their original labels. Those legacy entries cannot be assigned to new records. An operator can edit the historical record and explicitly select an active entry. The original saved payload is retained until a successful change persists the migrated database.

Archiving is reversible for saved directory entries. Archived entries remain selectable only where already referenced. Renaming a directory entry updates the choices for future assignments. An unchanged reference keeps its original label when a historical record is saved. Write validation rejects unknown IDs, wrong-directory references, and duplicate directory IDs. The app checks for intervening changes in another tab before saving, although local storage offers no transaction across tabs. Unreadable or unsupported saved data opens a read-only sample view and is left in storage.

## Production boundary

The role switcher demonstrates navigation only. The client view exposes approved sample reports from the same local dataset. Local storage provides no tenant isolation, authentication, backup, secure document storage, or audit trail. Use fictional data. Report and performance text are local templates or rule-based features. There is no live AI.

Before introducing production data, move storage behind authenticated server-side APIs and enforce tenant and role boundaries independently of the UI. Evaluate a modular TypeScript application and PostgreSQL with tenant-scoped policies and audited access. Production scheduling, wage calculations, and financial metrics need deterministic rules. Any future AI workflow requires scoped retrieval, evidence attribution, and human approval for consequential actions.
