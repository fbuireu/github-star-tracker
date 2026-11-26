# src/config

The only place that reads GitHub Action inputs for tracking behaviour and the only place that reads the
repo's `star-tracker.yml`. It produces a fully-populated `Config` (every field always present, never
`undefined`) plus the `Visibility` and `Chart*` enums other layers reference. It does **not** read the SMTP
inputs (`@infrastructure/notification` does), does **not** read `github-token` / `github-api-url`
(`@application/tracker` does), and caps no value: a number is checked for its sign at most.

`loadConfig()` takes no arguments and reads the ambient inputs; read
[ADR 0018](../../docs/adr/0018-loadconfig-reads-the-ambient-action-inputs.md) before giving it parameters.

[`types.ts`](./types.ts) holds `Config` and the enums, [`defaults.ts`](./defaults.ts) holds `DEFAULTS`,
[`parsers.ts`](./parsers.ts) holds pure coercions used only here, with its own colocated [`parsers.test.ts`](./parsers.test.ts), and [`loader.ts`](./loader.ts) is
the resolver.

The validating parsers are `zod/mini` schemas behind plain functions: each one is
`<Concept>Schema.safeParse(value).data`, so a value the schema rejects is `undefined` and the caller's fallback
runs ([ADR 0023](../../docs/adr/0023-untrusted-input-is-validated-with-zod-mini.md)). They take `unknown`, which
lets one parser serve both the input string and the raw YAML value. The list parsers (`parseList`,
`parseNumberList`, `toStringList`) split and de-duplicate rather than validate, and are hand-written. `loader.ts`
checks four values itself: the file's top level (`ConfigFileSchema`), `VisibilitySchema`,
`DataBranchSchema` and the enum schema each `enumField` row builds once, the first three through `z.validate` and
`DataBranchSchema` through `safeParse`, because `z.validate` narrows to a schema's input type and only a parse hands
back the `DataBranchName` brand. `DataBranchSchema` is `isDataBranchName` from
[`@domain/brands`](../domain/brands.ts), git's ref rules, behind a `z.string()`. None of them transforms and each
message is written here, so the value that passes is the value that was given.
`CustomMilestonesFileSchema` is the one schema it parses with, turning a YAML list or number into the text
`parseNumberList` reads.

## The field table

`loadConfig` does **not** resolve keys one at a time. `FIELD_SOURCES` in `loader.ts` is one row per key
naming how to parse the action input and how to parse the config-file value; `resolveTabledFields` folds it,
deriving the kebab-case input name from the key and falling back to `DEFAULTS`. Adding a `Config` field
means adding a row, not the same edit repeated in place after place.

The row types are the vocabulary: `boolField`, `positiveField`, `nonNegativeField`, `listField` and
`enumField(allowed)`. The rows that pass `namesFallback: true` to `scalarField` (`chart-line-color`,
`chart-line-width`) are what makes their warning name the fallback rather than say "Ignoring it."

Some keys are deliberately outside the table, and each is a documented exception: `visibility` throws
instead of warning, `dataBranch` runs an extra validator, `sendOnNoChanges` never reads the config file and
never warns, and `chartCustomMilestones` has its own precedence (see below).

## Invariants & rules

- **Precedence, per key: action input, then config-file value, then `DEFAULTS`.** Never reversed. Enum keys
  use `input || fileValue`, so an empty-string input falls through; everything else uses `??` on the _parsed_
  result, so a value that parses to `false` or `0` still beats the file.
- A config-file value of the wrong kind is ignored rather than crashing the parser: `min_stars: true` falls
  back to the default. Nothing casts the YAML: `loadConfigFile` returns `unknown` values and each parser or
  schema decides what it accepts, so a bare number for `chart_custom_milestones` reads as a list (`1000` is
  `[1000]`) and a non-string `data_branch` throws its own "quote it" error (below).
- `emailTheme` is the one key whose default is another key. It resolves through `enumField` like every
  other enum row, but `ChartTheme.AUTO` is not a value it keeps: `auto` collapses to the already-resolved
  `chartTheme` before the `Config` is built, so `Config.emailTheme` is what the email should actually use and
  no consumer re-derives it. `DEFAULTS.emailTheme` is therefore `auto`, a marker meaning "inherit" rather
  than a palette, and it exists mainly so the config-file key `email_theme` is derived.
- That collapse is positional in `loadConfig`'s `Config` object literal, not in `FIELD_SOURCES`.
  `chartTheme` and `emailTheme` are both ordinary `enumField` rows and `resolveTabledFields` resolves them
  independently, so reordering the rows changes nothing. What does matter is that the `emailTheme:` line
  sits **after** `...tabled` in the literal: above the spread, the un-collapsed `auto` from `tabled` would
  win back.
- **Only these throw**: an unknown `visibility` (a non-string one from the file included), an invalid
  `data-branch`, and a config file that exists but cannot be read. Everything else falls back: a bad input other
  than `send-on-no-changes`, a bad enum from either source and malformed YAML warn, and any other bad
  config-file value is silent (see _Gotchas_). A missing config file is `info`, not a warning.
- `Config.dataBranch` is a `DataBranchName`, so the one path that reaches git as a branch name has passed
  `isDataBranchName`: `resolveDataBranch` for an input or the file, and `DEFAULTS`, which builds its default with
  `toDataBranchName` (it throws on a name the rules reject, at module load).
- `data-branch` validation rejects `''`, `'@'`, whitespace, `~ ^ : ? * [ \`, control characters, the
  sequences `..` `//` `/.` `@{`, a leading `-` `.` `/`, and a trailing `/` `.` `.lock`. It accepts
  `data/star-tracker`, `_star-data`, `stars@v2`, `v1.2.3`, `UPPER_case-1`. A config-file value that is not a
  string (`data_branch: 2026`, `data_branch: true`) throws a different message asking for it to be quoted,
  because the git-rules message would be wrong about `2026`.
- Booleans use different vocabularies on each path. Action inputs accept only `true`/`false`, so `yes`, `on` and
  `1` are **invalid** and warn. Config-file values accept the full YAML set (`true|yes|on|y|1` /
  `false|no|off|n|0`), and a quoted `"false"` is `false`, not a truthy string.
- Numbers are strict. A string input must match `/^[+-]?\d+$/` after trimming, so `'3.7'` and `'42abc'`
  are rejected outright with no partial parse; a YAML number is truncated with `Math.trunc`.
- **Sign is enforced per key, and the parser a key uses is what enforces it.** `max-history`, `top-repos` and
  `smart-sampling-pages` use `parsePositiveNumber` (`> 0`), so `0` and negatives fall back to the default.
  `min-stars`, `chart-max-points` and `smart-sampling-threshold` use `parseNonNegativeNumber` (`>= 0`), which
  is what keeps `chart-max-points: 0` alive as a meaningful value, full history at weekly resolution, while
  still rejecting negatives. Rejecting `max-history: 0` matters downstream: `addSnapshot` trims with
  `.slice(-maxHistory)`, and `slice(-0)` would keep the entire array. `notification-threshold` enforces no
  sign: `parseNotificationThreshold` keeps a negative integer.
- `chart-line-width` is the only decimal field and requires finite **and > 0**.
  `notification-threshold` matches `'auto'` **exactly**: no trim, no case-fold, so `'Auto'` is rejected.
- Lists: `parseList` returns `undefined` (not `[]`) for empty input so the file value can still win, while
  `toStringList` **preserves an empty array**, so `only_repos: []` in the file yields `[]` rather than falling
  back to `DEFAULTS`.
- `chart-custom-milestones` has special-cased precedence: a non-empty _input_ wins outright, even when it
  parses to `[]`, and the file value is not consulted. It keeps finite values `> 0`, de-duplicates and sorts
  ascending, and uses `parseInt` per segment, so `'2500abc'` yields 2500 unlike the strict number parser.
- Config-file keys are derived mechanically from `Object.keys(DEFAULTS)`. Both `snake_case` and
  `kebab-case` are read, `snake_case` wins when both are present, and there is no hand-written key map, so
  adding a `Config` field automatically makes it file-readable.
- **`sendOnNoChanges` is the one key that cannot come from the config file.** Input-only, parsed with a bare
  boolean parser, and an invalid value is silently ignored with no warning.
- If `readOnly` is true and the threshold is anything other than `0`, `loadConfig` warns: the Notification
  Baseline lives on the Data Branch, which a read-only run never updates.

## action.yml cross-check

[`docs/docs-consistency.test.ts`](../../docs/docs-consistency.test.ts) reads the real [`action.yml`](../../action.yml) too, and asserts the **prose**: every overridable
input states its real `DEFAULTS` value as `(default X)` and carries `(overrides config file)`.

[`action-inputs.test.ts`](./action-inputs.test.ts) reads the real `action.yml` and asserts every `Config` key except `sendOnNoChanges`
has a kebab-case input whose `default` is **empty**, and that only `config-path`, `send-on-no-changes` and
`smtp-port` carry a non-empty default. **Never add a `default:` to an overridable input**: the test fails and
the config file stops working, because a non-empty default always beats it.
[ADR 0020](../../docs/adr/0020-overridable-inputs-declare-an-empty-default.md) records why that is a
precedence trap rather than a lint rule, and why those inputs are safe exceptions.

It derives the input name with **`toActionInputName`, exported from `loader.ts`**, the same function the fold
uses, so the test cannot disagree with the loader about what a key is called. It also pins the `outputs:`
block: every key, alphabetical, each described. That list is the only executable check on the output
contract _from the manifest side_; [`tracker.test.ts`](../application/tracker.test.ts) closes the loop from the code side by comparing the
names `setOutputs` actually emits against `action.yml`. Between them the contract is checked in both
directions; the manifest list alone compares a copy of `action.yml` with `action.yml` and cannot notice an
output going missing from `setOutputs`. What each output _means_ is
[`src/application/`](../application/AGENTS.md)'s to document; this folder only checks that the manifest and
the code agree on the names.

Real defaults therefore live in `defaults.ts` and are only _described_ in the `action.yml` prose. Every
overridable input does state its default in that prose today, so check `defaults.ts` before trusting a
description rather than assuming one is missing. Some of those descriptions promise behaviour this folder does
not implement:

- `chart-max-points` says "capped at 365". That clamp is **not** applied here: `loadConfig` passes the raw
  integer through, and `MAX_HISTORY_BUCKETS` in `@domain/star-history` does the capping.
- `chart-custom-milestones` says it "Requires chart-milestones to be enabled". Nothing enforces that; the two
  resolve independently, so custom milestones combined with `chart-milestones: false` silently do nothing.

Some literals are written twice, once in the manifest and once in code: `smtp-port`'s `"587"`
(`DEFAULT_SMTP_PORT` in `@infrastructure/notification/email`), `config-path`'s `'star-tracker.yml'`
(`DEFAULT_CONFIG_PATH` in `loader.ts`) and `send-on-no-changes`'s `'false'` (`DEFAULTS.sendOnNoChanges`).
The manifest's copy is the live one, because the runner supplies it whenever a workflow leaves the input
unset, and the code's copy is the fallback when the input arrives empty. Every one of those pairs is pinned by
`action-inputs.test.ts`, so change both copies together. `send-on-no-changes` is the asymmetric one:
`DEFAULTS.sendOnNoChanges` is reached **only** through an empty or unparseable input, so a drift there shows
up as an invalid value behaving differently from an absent one rather than as a changed default.

## Gotchas

- `loadConfigFile` returns every file key, with `undefined` for absent ones, so `'minStars' in fileConfig`
  is not a presence test; use `??`. It returns `{}` when the file is missing, empty, unparseable, or parses
  to anything but a mapping (a list, a scalar).
- Config-file parse failures are mostly silent. Only the enum fields warn, because they are fed
  `input || fileValue`; everything else warns on the input side only. A bad `min_stars: "abc"` in the YAML
  falls back with no warning at all.
- An unquoted hex colour in YAML is parsed as a number (`chart_line_color: 123456`), and the file parser
  accepts strings only, so it silently becomes the default. Quote it. `action.yml` warns about the
  `#`-starts-a-comment half of this trap but not the numeric half.
- `enumField` takes `input || fileValue`, so an empty string means "not set" and returns the fallback
  **without** warning. Only a non-empty, non-matching value warns, a non-string file value included.
- A YAML list is not a boolean: `parseFileBool` accepts a boolean, a string or a number and nothing else, so
  `include_forks: [yes]` falls back to the default without a warning.
- **Warning wording is asserted verbatim**, including the Oxford comma
  (`'Invalid locale "fr". Must be "en", "es", "ca", or "it". Falling back to "en"'`). The generic parser
  message deliberately does _not_ name a fallback, because the config file may still supply one.
- [`loader.test.ts`](./loader.test.ts) is the real specification for this folder.
