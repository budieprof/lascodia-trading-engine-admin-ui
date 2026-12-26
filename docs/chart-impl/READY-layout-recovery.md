# Layout recovery and concurrent edits · C15 · 27 December 2026

**Ready for combined verification** · Code `10b7d10dfb578633cda61881f4dd9e5334f64ee1` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates the changes. Configuration, order paths, account and external exposure rules, Pine calculations, global styles, pictures and thresholds are unchanged.

## Changes

- Confirmed deletion retires that layout’s offline draft and pending links before the replacement read. If the read fails or times out, the page opens an unsaved blank chart with an error. Typing during the wait keeps a separate draft. The existing default layout is created only on confirmation that there is no active layout.
- Reset, Restore and conflict resolution preserve recovery copies when the five-copy or 400,000-character limit is reached. Where replacing one copy will make room, the operator selects it and confirms. Deletion also requires confirmation and matches the selected copy again before writing.
- Rename and Copy accept a local autosave during the name prompt. Refused names stay with the action and source on this page. An overlapping edit retries after a successful rename. Switching charts can advance the revision without changing the layout. The service checks the last confirmed name and shared state before accepting that revision. A different editor buffer or unknown field still requires a choice.
- The phone toolbar wraps below 621 px so the layout picker remains reachable. The layout menu includes a delete button beside each copy.

## Evidence

**197/197** targeted default Vitest cases passed, one file at a time. `workspace-sync.service.spec.ts` passed 119, `chart-layout-actions.spec.ts` 25, `previous-versions.spec.ts` 13 and `chart-page-sections.spec.ts` 40. Running the final workspace spec against the service at `787a7bbd` reproduced 20 failures with 99 passes. [REPORT.md](REPORT.md#checks-for-the-current-candidate) maps each item to its commit, test and prior failure. Scoped two-pass formatting and Git whitespace checks passed.

## Risks and checks for the integrator

- The duplicate endpoint accepts a name only. Checking the source by GET before copying cannot prevent a second writer changing it between requests. The source remains untouched by Copy. Refused names last for this page instance. Recovery copies require writable browser storage. Keep both remains available when no single replacement fits.
- Two new mocked `readability MODES older copies` cases were written and left unrun under the 00:25 instruction. Verify focus and Escape, the replacement prompt, the older-copy menu and the wrapped toolbar at 390×844. Check the mouse path at 1440×900 and the existing newest-copy confirmation. Review the full-page axe scans, display request guard, ticket checks and exposure.
- The integrator owns production compilation, the 28 kB component style budget, browser execution and Linux comparisons. There is no fresh style measurement for this revision.
