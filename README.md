# Sentinel Operations

Sentinel Operations is a private security operations management prototype for small and midsize security companies. The demo includes officers, sites, schedules, timekeeping, reports, performance reviews, compliance, patrols, contracts, a sample client view, and a rule-based briefing.

## Run locally

From the repository root, run:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000/> and select **Open demo**. Use a current browser with JavaScript and local storage enabled. The application uses browser JavaScript modules and needs to be served over HTTP or HTTPS. There are no build dependencies, API keys, or environment variables to configure.

## Use the directories

In the Management or Supervisor demo view, open **Sites** or **Officers** to add, edit, archive, or restore entries. Active directory entries are available in the relevant operational forms. Archived entries stay linked to their historical records. Scheduling also offers **Unassigned**.

On a site record, set **Daily staffing target** to the minimum number of distinct officers you want scheduled each day. Leave it blank to skip gap checks. An archived site keeps its setting and resumes gap checks when restored.

When adding or editing an officer, pick a **Status** and open **Qualifications** to check all that apply. An officer can have both **Armed** and **AED/First Aid**, for example. The status records employment information. Use the separate archive action to remove an officer from the available directory.

Saved records are specific to the browser profile and origin. A legacy database is converted in memory when opened and written in the new format on the first successful save. Use fictional data in this prototype. Demo role selection, the client view, and rule-based drafts provide no authentication, access isolation, or live AI.

## Schedule a shift

**Scheduling** opens to the current Monday–Sunday week. Use **Previous week**, **This week**, or **Next week** to navigate. Choose **Unassigned** from the **Assignment** filter to find open shifts, or switch **Schedule view** to **All shifts** for the full list.

**Staffing coverage by day and site** counts scheduled shifts with an officer, shifts listed as Unassigned, and older shifts with an unresolved officer. It covers the full selected week regardless of the shift list filter. Overnight shifts count on each day they cover, and undated shifts are shown separately.

When an active site has a target, the summary shows how many distinct officers are scheduled each day and flags any shortfall, including days without shifts. Multiple shifts worked by the same officer at the same site on one day count once toward the target. Unassigned and unresolved shifts do not count. This is a daily headcount measure for planning. Hourly coverage and attendance are outside its scope.

Use **Add shift** or a shift's **Edit** button to select a location from the **Site** dropdown and a saved officer or **Unassigned** from the **Officer** dropdown. Enter the start and end dates and times. For an overnight shift, set the end date to the following day. Overnight shifts appear on both days they cover. An officer can have back-to-back shifts, but overlapping assignments for the same officer are blocked across all sites. Unassigned shifts can overlap.

Older shifts keep their original descriptions in **Undated shifts**. Edit a shift and supply both dates to place it on the weekly schedule and include it in overlap checks. The prototype assumes a shared local clock for all sites. It has no site time zones or daylight-saving transition handling.

## Verify and deploy

- With Node.js 22.7 or later, run `node --test` to verify migration, reference validation, scheduling rules, and weekly grouping.
- Smoke-test directory management and operational forms on both desktop and a narrow mobile viewport.
- Test migration with representative legacy browser data in a separate browser profile. Verify records before and after saving and reloading.
- Run `git diff --check` before committing.
- GitHub Pages serves the repository root from `main`. After merging a reviewed pull request, verify the Pages build and open the published application. [Sentinel Operations](https://cog-dub.github.io/sentinel-operations/)

See [ARCHITECTURE.md](ARCHITECTURE.md), [ROADMAP.md](ROADMAP.md), and [CHANGELOG.md](CHANGELOG.md).
