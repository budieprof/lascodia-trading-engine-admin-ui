# Layout saves across navigation · C14 and C15 · 27 December 2026

**Ready for combined verification** · `787a7bbd0d318a385238dd034068b5229ea608e9` on `origin/wip/feat/chart-readability`. Includes [saved layout safety](READY-layout-safety.md). The changes are behind `chart-readability`. No flag settings, order paths, display controls, styles, images or thresholds changed.

## What changed

- `4f4c7771` allows the new layout to save while the previous layout’s request is outstanding. The previous draft must still have a recovery copy before the switch. Its reply cannot release the new layout’s pending request.
- `787a7bbd` keeps the save or its acknowledgement when a quick return to the chart reads the same or an older revision. A read that already confirms the save lets the next edit use that revision. A competing change still opens review.

## Evidence

Default Vitest ran one file at a time. `workspace-sync.service.spec.ts` passed 92/92, `chart-keyboard.spec.ts` 35/35 and `chart-linked-charts.spec.ts` 23/23. [REPORT.md](REPORT.md) lists the five failures on the previous implementation. Scoped two-pass formatting and `git diff --check` passed.

## Risks for review

Two layouts can each have a request outstanding briefly. The service checks the identity of each request before clearing it and the original layout before accepting a reply. Recovery still depends on browser storage. Check a fast return, a competing save and switching while typing in the combined mocked browser review. Display-only link changes still require Save layout with links or an ordinary edit. The integrator owns compilation, browser checks and visual comparisons.
