# AGENTS.md

github-star-tracker is a GitHub Action that tracks star counts across a token owner's repositories.
[GLOSSARY.md](./GLOSSARY.md) is the domain vocabulary, [ARCHITECTURE.md](./ARCHITECTURE.md) the big picture and the
layer table the import check reads, and the wiki's [CI/CD guide](./docs/wiki/CI-CD.md) the workflows, the release job,
the secrets and the rulesets. Reviewing a diff: [CODING_STANDARDS.md](./CODING_STANDARDS.md).

## Versions

Node is pinned in `.nvmrc`, which `engines.node` mirrors and every job in [`ci.yml`](./.github/workflows/ci.yml)
installs through `node-version-file`, and pnpm in `packageManager`. Read a pin from its file: no document names a
version, and `pnpm test:docs` fails on one that does.

`engines.node` is the development pin; the action ships on `node24` (`runs.using` in `action.yml`, and the esbuild
`target`). esbuild lowers syntax without shimming runtime APIs, so a `node:` API newer than Node 24 type-checks, bundles
and passes `pnpm verify`, then throws on a GitHub runner, where nothing here runs the bundle first. Check a new `node:`
API against Node 24. For the same reason `tsconfig.json`'s `lib` is `ES2025`, the edition Node 24 implements whole, and
moves only with `runs.using`.

## Commands

```bash
pnpm build            # bundle src/index.ts into the committed dist/index.js
pnpm typecheck
pnpm test:ut          # vitest, the docs contract included
pnpm test:docs        # the docs contract alone: run it after editing any document
pnpm format:all       # biome check --write over the tree
pnpm verify           # every check CI runs
pnpm verify:changed   # what pre-push runs
```

Run one file with `pnpm vitest run src/domain/forecast.test.ts`. `test:ut:changed` picks tests through the import
graph, which no Markdown file is in, so a docs-only change needs `pnpm test:docs`. Biome's `--changed` diffs against
`main`, so on `main` `pnpm format:changed` checks nothing: use `format:all` there.

## Conventions

`pnpm test:docs` fails on a breach of the first five, and commitlint holds the commit format.

- One argument is positional; two or more are one object, typed `<FunctionName>Params`.
- `domain`, `presentation` and `i18n` must stay pure: no `node:*`, no `@actions/*`, no network, and no clock beyond an
  injectable `now`.
- No comments in hand-written source, doc comments and suppressions included. The reason for a line goes in the commit
  message, the pull request, an ADR or [CODING_STANDARDS.md](./CODING_STANDARDS.md).
- Data from outside the action goes through a `zod/mini` schema, never a cast, imported only as
  `import * as z from "zod/mini"` ([ADR 0023](./docs/adr/0023-untrusted-input-is-validated-with-zod-mini.md)).
- A cross-layer import goes through the layer's alias and a same-layer import stays relative. An alias is declared
  once, in `tsconfig.json` `compilerOptions.paths`, which `esbuild.config.mts` and `vitest.config.mts` both read, so a
  new one is that single edit.
- Conventional commits (commitlint + husky). semantic-release reads the type as the version bump, per the table in
  [CONTRIBUTING.md](./.github/CONTRIBUTING.md), so the type states what the change does for a user. Commits and pull
  requests carry the author's name alone: no `Co-Authored-By` or `Claude-Session` trailer, and no "Generated with
  Claude Code" line in a pull request body, which the squash merge copies into `main`. commitlint's
  `no-ai-attribution` rule refuses such a commit message in `commit-msg`; nothing checks a pull request body.

## Maintenance contract

Update the documents in the same commit as the code: a follow-up commit is a promise, not a fix. `pnpm test:docs` runs
[`docs/docs-consistency.test.ts`](./docs/docs-consistency.test.ts), which holds every document to the claims it can
check against the repository; when it fails, fix whichever side is wrong. Prose and rationale are still on you.

What to update when you change:

- a domain word, or a new one: [`GLOSSARY.md`](./GLOSSARY.md), vocabulary only;
- a rule about how code is written: [`CODING_STANDARDS.md`](./CODING_STANDARDS.md);
- a behaviour a doc states as an invariant or a gotcha: that bullet, or delete it if it stopped being true;
- a gotcha or a cross-file coupling the code does not show: the `AGENTS.md` of the folder it bites, created if the
  folder has none;
- a default, an input name or an output: `action.yml`, [`docs/wiki/Configuration.md`](./docs/wiki/Configuration.md),
  [`docs/wiki/API-Reference.md`](./docs/wiki/API-Reference.md), the README table,
  [`docs/wiki/Viewing-Reports.md`](./docs/wiki/Viewing-Reports.md) and the outputs line of
  [`ARCHITECTURE.md`](./ARCHITECTURE.md), always alphabetically and never appended at the end, `github-token` pinned
  first;
- a package script _Commands_ names, or the alias wiring: _Commands_ or _Conventions_ here;
- a layer boundary, the run order, the bundle or the release configuration: [`ARCHITECTURE.md`](./ARCHITECTURE.md);
- a workflow, a job, `prepare-env`, a secret, a ruleset or a required check:
  [`docs/wiki/CI-CD.md`](./docs/wiki/CI-CD.md), and the summary in `ARCHITECTURE.md` §5;
- a decision an ADR records: that ADR, amended, or superseded by a new one that says so in both `## Status` blocks.

A new ADR starts as a copy of [ADR 0000](./docs/adr/0000-adr-template.md), the template, which says when a decision
earns one and where to link it from.

## Gotchas

- `dist/index.js` is committed and is what `action.yml` runs, because GitHub runs a JS action straight from the
  repository with no install step ([ADR 0003](./docs/adr/0003-commit-the-bundled-dist-directory.md)). Only the
  `release` job rebuilds it, so a `refactor` or `chore` commit, which cuts no release, leaves `main`'s bundle behind
  its sources: commit your rebuild alongside the source. `pre-push` rebuilds it too, so a push can leave `dist/`
  dirty; commit that result rather than discarding it.
- Overridable inputs declare an empty `default:` in `action.yml`, because a non-empty one always beats the config
  file; the real default lives in [`src/config/defaults.ts`](./src/config/defaults.ts)
  ([ADR 0020](./docs/adr/0020-overridable-inputs-declare-an-empty-default.md)). The inputs that do carry one
  (`config-path`, `send-on-no-changes`, `smtp-port`) repeat it in code, and `src/config/action-inputs.test.ts` fails
  on a breach of either rule.
- Coverage skips the declaration modules (`types`, `defaults`, `constants`), so a changed constant gives no coverage
  signal while many tests assert the literals it yields: expect failures far from the edit.
- `minimumReleaseAge` in [`pnpm-workspace.yaml`](./pnpm-workspace.yaml) counts minutes, not days. The
  `# Renovate security update:` comment Renovate writes above a `minimumReleaseAgeExclude` entry is Renovate's, as
  `pnpm-lock.yaml` is pnpm's, and the YAML check in `pnpm test:docs` lets it through.
- The release config teaches both commit-parsing plugins the `!` grammar through `parserOpts`; without it a
  `feat(x)!:` commit is analysed with no type, the job ends green and nothing is released. `pnpm test:docs` holds the
  file to the configuration the sibling repositories share, and [ARCHITECTURE.md](./ARCHITECTURE.md) says what differs
  and why the `preset` route does not work here.
