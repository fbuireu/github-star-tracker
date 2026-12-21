# src/application

- `computeForecast` takes `chartHistories.reconstructedForRepo` as its `historyForRepo` hook, never `.forRepo`. Both
  type-check, but `.forRepo` falls back to the Stored History, so a repository with nothing reconstructed would be
  fitted to that History and reported as `ForecastSource.OWN`, which names its own reconstruction.
- `writeHtmlReport` runs before `branch.publish`, an order `tracker.test.ts` pins: a write failing after `publish` would
  end a Run that had already committed, pushed and emailed, with `setFailed` and most outputs unset, and a re-run would
  append a second Snapshot for the same observation.
- `ApiUrlSchema` pairs `z.url({ protocol: /^https$/ })` with a `z.regex` on the `https://` prefix, because zod insists
  on the `//` only when the protocol pattern is its own `^https?$`: the protocol check alone accepts
  `https:/ghes.corp.com`, which the URL parser reads as the host `ghes.corp.com`.
