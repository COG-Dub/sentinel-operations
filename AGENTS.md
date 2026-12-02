# Sentinel Operations development instructions

## Product and scope

- Build Sentinel Operations into a commercial, multi-tenant operations platform for private security companies with about 10–150 officers. Reflect actual security workflows and preserve the dark navy, mobile-friendly interface.
- Inspect the current repository, branch and relevant files before editing. Keep each contribution focused on the requested task. Preserve existing workflows and keep the static prototype deployable. Propose significant architecture changes before migrating frameworks.
- Treat local demo features as prototypes. Document simulated roles, rules, and draft generators accurately. Consult the roadmap and distinguish working functionality from planned features.

## Engineering and data protection

- Prefer readable, modular code and existing dependencies. Validate input at the write boundary, escape user content, and use stable internal identifiers for relationships. Version migrations and preserve historical records, including links to archived directory entries.
- Never commit credentials or place secret keys in frontend code. Use fictional data in the local prototype. Production access must be authorized, tenant-scoped, and audited, including support access.
- Use deterministic validation for scheduling, wage calculations, and financial metrics. Verify regulatory requirements against authoritative sources before implementing compliance rules.
- Preserve original notes and evidence. Keep future AI retrieval scoped to authorized records and require human review for consequential actions. Never use protected characteristics or protected leave as negative inputs to an evaluation.

## Verification and repository workflow

- Test normal entry points, affected existing workflows, saved-data migration and reload, and desktop and mobile browser layouts. Check for JavaScript errors and relevant security risks. Report only checks actually run.
- Maintain README setup and deployment steps, CHANGELOG entries, the ROADMAP, and ARCHITECTURE decisions as they change.
- Use descriptive commits and focused pull requests targeting `main`. Preserve existing work and verify the Pages build and live URL before claiming deployment.
- In the completion report, list changes, files, bugs fixed, tests, limitations, security considerations, commit or PR, deployment status, and the recommended next task.
