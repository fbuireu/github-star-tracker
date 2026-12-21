# src/config

- In the `Config` literal `loadConfig` builds, the `emailTheme:` line sits after `...tabled` on purpose: it collapses
  `auto` to the resolved `chartTheme`, and placed above the spread the un-collapsed `auto` from `tabled` would win back.
- `max-history` stays positive: `addSnapshot` trims with `.slice(-maxHistory)`, and `slice(-0)` keeps the whole array.
- `action.yml` says `chart-max-points` is capped at 365. The cap is `MAX_HISTORY_BUCKETS` in `@domain/star-history`;
  this folder passes the raw integer through.
- `DataBranchSchema` runs through `safeParse` rather than `z.validate`, because `z.validate` narrows to the schema's
  input type and only a parse hands back the `DataBranchName` brand.
