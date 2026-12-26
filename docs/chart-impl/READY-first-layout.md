# First layout recovery · C15 · 27 December 2026

**Ready for combined verification** · Code `e2bd7e28dd4df85292fbc4836ffcfa5c8a7791ff` is on `origin/wip/feat/chart-readability`. The existing `chart-readability` flag gates both fixes. Configuration, order paths, Pine calculations, exposure, styles and visual baselines are unchanged.

## Changes

- `89221607` keeps an unsaved draft open when a reload finds a different saved layout. The chart shows “Not saved” and retains the Pine buffer and pending links. If the name and all shared fields match, the console accepts the saved layout and retains device sizes. The flag-off case still opens the engine’s active layout.
- `e2bd7e28` keeps the original first save in charge of assigning the ID on a quick return to the chart. Further typing goes to that ID after the reply. The tests cover an empty layout list and another active chart.

## Checks

**168/168** passed in two separate default Vitest runs. `workspace-sync.service.spec.ts` passed 125 and the integration branch’s `layout-safety.spec.ts` at `49453109` passed 43 in a temporary copy using `appStorage` for cleanup. [REPORT.md](REPORT.md#first-layout-checks) lists the test filters and reverse proof. The previous service failed five of the final 125 workspace cases. The scoped two-pass format and Git whitespace checks passed.

The recovered draft made zero create and update requests on a display change, focus and six seconds of timer advancement. An explicit link save created one separate layout. Both rapid-return cases sent one create, then one update for the subsequent edit on revision 1 of that same layout.

## Risks

- Recovery across a full reload depends on writable browser storage. Before the first reply there is no durable layout ID to match. A chart with an identical name and shared content is indistinguishable from a successful first save. An unmatched draft stays local until an ordinary edit, explicit save or route flush saves it separately.
- The route-return cases cover a delayed reply within one session. They do not establish exactly-once delivery across a network failure. The integrator owns production compilation and mocked browser, accessibility and visual checks, including the two earlier older-copy cases.
