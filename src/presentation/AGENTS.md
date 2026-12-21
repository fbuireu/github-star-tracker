# src/presentation

- `ReportParams.history` and `velocityHistory` are adjacent, same-typed and not interchangeable. `history` is the chart
  history, whose Snapshots are buckets spaced by `chart-max-points`; Velocity must read the Stored History, or
  `starsPerDay` becomes an average over one bucket. `renderRun` is the one production caller that fills them.
- A chart style option is projected from `Config` twice: by the `style` object in `charts.ts` for the SVG, and by
  `emailChartStyle` in `shared.ts` for the email. An option both chart systems honour goes into both, plus a row in the
  shared-option table of `run.test.ts`, which renders a Run per row and asserts the change reaches both. The two stay
  separate because their parity is false: `chart.ts` draws `rounded-step` as `monotone` and `catmull-rom` as
  `cubic-bezier`, reads `emailTheme` rather than `chartTheme`, and never receives `maxPoints`
  ([ADR 0022](../../docs/adr/0022-a-concept-earns-a-type-when-it-crosses-a-boundary.md)).
- The email chart is a QuickChart PNG, which bakes its background in, so it cannot honour `auto`: `auto` resolves to the
  light palette, and `email-theme` exists to force it apart from `chart-theme`. Its other limits, and why every URL pins
  Chart.js 4 (`v=`), are [ADR 0010](../../docs/adr/0010-quickchart-renders-the-email-charts.md).
- The HTML Report is an email body, so it carries no `<details>`, which mail clients do not support; `html.test.ts`
  pins that.
- The SVG `@keyframes` use `0%` and `100%`, never `from` and `to`: `run.test.ts` fails a Run rendered in another Locale
  whose output, stylesheet included, holds a word of the English bundle.
- A dashed series gets no draw-on animation, because the animation drives `stroke-dasharray` and would replace the dash
  pattern.
- In `ColorPalette`, `white` is the background colour (`#0d1117` in the dark palette). The Badge draws its text in it,
  which holds only while the Badge stays on `LIGHT_PALETTE`.
- A per-repository Forecast Chart is `forecast-<owner>-<repo>.svg`: as a suffix, `-forecast` would collide with the
  star-history Chart of any repository named `*-forecast`.
- The markdown Report links its charts as `./charts/<file>`, the directory `@infrastructure/persistence` writes them to
  beside the Report.
- `markdown.test.ts` and `html.test.ts` each plant a marker in every GitHub-sourced field, in the case "escapes every
  GitHub-sourced string it prints"; a new field joins that fixture in both.
