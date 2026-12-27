# Console build 7: Codex picks up to `8380f62d`

Branch `next/console-7`, cut from `d22e9e4a`. Nothing here has been built or run yet.

## Release note

- With chart readability on, a price stamped more than 60 seconds behind the engine clock no longer moves the candle, unless it is marked as delayed. Before, it was drawn at the current time. The age label shows it as old, and the re-read every minute still corrects the bar. A feed with a wrong clock therefore looks slow. **This applies only once `fb5614d8` or its fix is in the build.**

## Held back

- `fb5614d8`: the slower leg of a synthetic chart is dropped. Needs a fix.
- `f04e7bcd` `c3590cb9` `e0126705` `1134e04c` `30c6ad81` `fe4679db` `2b12a5a9` `17b2f5e5` `f774d3ff`: the export preview expires on each paper re-read. Needs a fix.
- `e124de9f` `63b71178` `3606216a` `b48482f0` `b1516ce4` `0569315b` `9dd1f480` (candle recovery): `e124de9f` reads `exportReader`, which `fe4679db` defines; the others build on it, on `fb5614d8` or on the export review.
- `a3af0c31`: replaced here by a corrected version.
- `60ca2f62` `665c6127` `bbeed31d` and later: not reviewed.
