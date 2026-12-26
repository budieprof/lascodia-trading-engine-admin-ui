# Saved layout safety · C14 and C15 · 27 December 2026

**Ready for the integrator’s combined gate** · Code `801a9978140753133c8215003abc80ade9db3780` on `origin/wip/feat/chart-readability` includes console-3 at `1d8d1d1a`. [REPORT.md](REPORT.md) maps the nine findings to commits, tests and reverse results.

## Changes and flag

- With `chart-readability` enabled, a late save cannot replace another chart, create a copy after a deliberate deletion or show the wrong local side of a conflict. Pending commands protect edits made while waiting. Rename always checks the revision in this path. Rename and Copy recheck the open layout after the name prompt.
- On reload, an unconfirmed edit displaced by another device’s selection gets a recovery copy on its original layout. The layout menu offers older copies and requires confirmation before applying one. A session snapshot cannot evict a recovery copy.
- An accepted leave-tab request suspends the duplicate timer. The next save or return to the tab checks the original layout and compares shared content. A competing edit still needs review.
- A change of active layout increments revisions. Staged settings carry the confirmed display fields and chart identities so they can be applied over current server content after a switch or copy. A display gesture alone never starts a write.
- No flag settings, live order paths, exposure rules, Pine calculations, styles or visual tolerances changed. The legacy flag-off rename and conflict paths retain their existing behaviour.

## Local checks

Each default Vitest file ran separately under the 23:58 operator instruction. **150/150 passed** across `workspace-sync.service.spec.ts` (86), `chart-layout-actions.spec.ts` (20), `previous-versions.spec.ts` (11), `layout-conflict.spec.ts` (6), `layout-reset.spec.ts` (3) and `workspace-state.spec.ts` (24). Running the final two edited specs against pre-fix modules produced 26 failures across all nine findings. Scoped two-pass formatting and `git diff --check` passed. The console-3 visual config, unmasked visual spec and five reference images are unchanged from `1d8d1d1a`.

## Risks and remaining checks

- Recovery history stays local to this person, organisation, browser and layout. It holds up to five copies within the existing 400,000-character serialised limit. When the browser cannot keep a displaced edit, its original layout stays open with “Not saved”. A stopped command may need to be retried. Check the list first if the engine already accepted a create or copy.
- Older staged settings without a recorded display baseline use conservative conflict handling. A background refresh needs evidence of reactivation before it can accept an advanced revision with pending links.
- The integrator owns production compilation, the 28 kB style budget, component tests, mocked browser safety, menu accessibility, responsive checks and visual comparisons. No independent build, browser, visual job or release ran.
