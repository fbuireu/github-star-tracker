# src/domain

- `history.snapshots` is assumed chronologically ascending and nothing here sorts it: `getBaselineSnapshot`,
  `computeVelocity`, `calendarDays` and `buildAxisLabels` all go wrong silently on unsorted input.
- A windowed Comparison Window picks the newest Snapshot at or before `now - windowDays + 6h`. The 6-hour slack is
  there because GitHub starts scheduled workflows late under load, and without it that jitter would put a Run just
  under the window.
- Removed means absent from the current list, not deleted: a rename, a filter edit, an archived repository or a
  `min-stars` rise charges its whole Star Count to `lostStars`, and a rename pairs it with a New Repository at
  `delta: 0`. That is deliberate and pinned in `comparison.test.ts`; the user-facing half is _Repository Identity_ in
  `docs/wiki/Known-Limitations.md`.
- `calendarDays`, which spaces the Snapshots every Forecast Method fits, and `computeVelocity` read an unparseable
  timestamp under different policies on purpose
  ([ADR 0017](../../docs/adr/0017-velocity-and-forecast-read-unparseable-timestamps-differently.md)): routing Velocity
  through `calendarDays` would turn its `null` into a fabricated rate with no test failing.
- `diffStargazers` sorts new Stargazers with `localeCompare` on the raw `starredAt`, which is correct only while every
  value is a same-format ISO string.
- `buildStargazerMap` seeds from the previous map, so a repository that leaves the Tracked Set keeps its entry and
  nothing prunes `stargazers.json`
  ([ADR 0019](../../docs/adr/0019-the-stargazer-map-retains-untracked-repositories.md)), and a sampled or `incomplete`
  repository keeps its previous logins
  ([ADR 0012](../../docs/adr/0012-unreadable-stargazer-lists-keep-their-previous-logins.md)).
- A schema makes a brand with `z.pipe(z.string(), z.custom<Foo>(isFoo))`, never zod's `.brand<"Foo">()`, whose brand
  type is zod's own, cannot be named in this pure layer and is not assignable to the one `brands.ts` declares.
